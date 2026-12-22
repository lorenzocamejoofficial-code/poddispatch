/**
 * submit-gemsis-pcr — Phase 7
 *
 * Queues or immediately POSTs a NEMSIS eRecord for a single trip to the
 * destination state's Web Service. Called on PCR finalize (real path) and
 * from the nightly retry cron for previously failed submissions.
 *
 * Request:
 *   { trip_id: string, test_mode?: boolean }
 *
 * The XML exporter lives in the app bundle, so this function only handles:
 *   1. Load context (agency, personnel, vehicle, trip, patient)
 *   2. Build the XML (via a copy of the exporter shipped alongside)
 *   3. POST to the state endpoint (or record a queued row if no endpoint yet)
 *   4. Persist status + ack XML to nemsis_submissions
 *
 * Also accepts { submission_id } to send a record that is already queued
 * (the Georgia 3.5.0 XML queued by ga-pcr), and { submission_id, action:
 * "status" } to ask Georgia for the result of one still processing.
 *
 * Transport + auth rules live in ./gemsis-ws.ts (NEMSIS V3 SOAP SubmitData,
 * credentials from GEMSIS_WS_USERNAME / GEMSIS_WS_PASSWORD / GEMSIS_WS_TOKEN).
 * EMS only — a DEMDataSet is refused. Only a test company with a state-issued
 * agency ID transmits to the test site; everything else stays queued.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import {
  buildEmsDataSet,
  type ExportContext,
  type PcrExportInput,
} from "../_shared/nemsis/exporter.ts";
import { SOAP_ACTIONS } from "../_shared/nemsis/cta-soap.ts";
import {
  buildGemsisStatusEnvelope,
  buildGemsisSubmitEnvelope,
  classifyGemsisResponse,
  type GemsisCredentials,
  inspectPayload,
  readGemsisCredentials,
  scrubCredentials,
  STATE_ENDPOINTS,
  transmitBlockReason,
} from "./gemsis-ws.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type CompanyRow = {
  id: string; name: string; npi: string | null;
  state_ems_agency_number: string | null; state_ems_license_state: string | null;
  is_sandbox?: boolean | null; creator_test_tenant?: boolean | null;
};
// deno-lint-ignore no-explicit-any
type Db = any;

async function soapCall(endpoint: string, action: string, envelope: string, creds: GemsisCredentials) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: `"${action}"` },
    body: envelope,
    signal: AbortSignal.timeout(90_000),
  });
  const text = scrubCredentials(await res.text(), creds).slice(0, 500_000);
  return { ok: res.ok, text };
}

/** Sends one queued EMS record. Every outcome is written to the row. */
async function transmit(supabase: Db, submissionId: string, payloadXml: string, company: CompanyRow, state: string, test_mode: boolean) {
  const blocked = transmitBlockReason(company, state, test_mode);
  if (blocked) return json({ submission_id: submissionId, status: "queued", note: blocked }, 202);
  const endpoint = (test_mode ? STATE_ENDPOINTS[state]?.test : STATE_ENDPOINTS[state]?.prod)!;

  const { creds, missing } = readGemsisCredentials((n) => Deno.env.get(n));
  if (!creds) {
    return json({
      submission_id: submissionId, status: "queued",
      note: `State web-service credentials are not set (${missing.join(", ")}) — queued, nothing transmitted.`,
    }, 202);
  }
  const fail = async (msg: string, http: number) => {
    await supabase.from("nemsis_submissions").update({ status: "error", error_message: msg }).eq("id", submissionId);
    return json({ submission_id: submissionId, status: "error", error: msg }, http);
  };
  const inspected = inspectPayload(payloadXml);
  if (inspected.ok === false) return await fail(inspected.reason, 422);

  const agencyId = company.state_ems_agency_number!.trim();
  await supabase.from("nemsis_submissions")
    .update({ status: "submitting", endpoint_url: endpoint, submitted_at: new Date().toISOString(), error_message: null })
    .eq("id", submissionId);
  try {
    const res = await soapCall(endpoint, SOAP_ACTIONS.SubmitData,
      buildGemsisSubmitEnvelope(creds, agencyId, payloadXml, inspected.schemaVersion), creds);
    const outcome = classifyGemsisResponse(res.ok, res.text);
    await supabase.from("nemsis_submissions").update({
      status: outcome.status, ack_xml: res.text, error_message: outcome.message,
      acknowledged_at: outcome.status === "submitting" ? null : new Date().toISOString(),
    }).eq("id", submissionId);
    return json({ submission_id: submissionId, status: outcome.status, status_code: outcome.statusCode, message: outcome.message }, 200);
  } catch (e) {
    const msg = scrubCredentials(e instanceof Error ? e.message : String(e), creds);
    await supabase.from("nemsis_submissions").update({ status: "error", error_message: msg, retry_count: 1 }).eq("id", submissionId);
    return json({ submission_id: submissionId, status: "error", error: msg }, 502);
  }
}

/** Asks Georgia for the result of a record it was still processing. */
async function checkStatus(supabase: Db, row: { id: string; ack_xml: string | null; endpoint_url: string | null }, company: CompanyRow) {
  const handle = classifyGemsisResponse(true, row.ack_xml ?? "").requestHandle;
  if (!handle || !row.endpoint_url) return json({ error: "This submission has no state request handle to look up." }, 409);
  const { creds, missing } = readGemsisCredentials((n) => Deno.env.get(n));
  if (!creds) return json({ error: `State web-service credentials are not set (${missing.join(", ")}).` }, 412);
  try {
    const res = await soapCall(row.endpoint_url, SOAP_ACTIONS.RetrieveStatus,
      buildGemsisStatusEnvelope(creds, (company.state_ems_agency_number ?? "").trim(), handle), creds);
    const outcome = classifyGemsisResponse(res.ok, res.text);
    // A failed lookup must not overwrite the stored acknowledgment or its handle.
    if (outcome.status === "error") return json({ submission_id: row.id, status: "submitting", error: outcome.message }, 502);
    if (outcome.status !== "submitting") {
      await supabase.from("nemsis_submissions").update({
        status: outcome.status, ack_xml: res.text, error_message: outcome.message, acknowledged_at: new Date().toISOString(),
      }).eq("id", row.id);
    }
    return json({ submission_id: row.id, status: outcome.status, status_code: outcome.statusCode, message: outcome.message }, 200);
  } catch (e) {
    return json({ submission_id: row.id, status: "submitting", error: scrubCredentials(e instanceof Error ? e.message : String(e), creds) }, 502);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  let body: { trip_id?: string; submission_id?: string; action?: string; test_mode?: boolean };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  const trip_id = body.trip_id;
  const submission_id = body.submission_id;
  if (submission_id !== undefined) {
    if (typeof submission_id !== "string" || !UUID.test(submission_id)) return json({ error: "submission_id must be a UUID" }, 400);
    if (body.action !== undefined && body.action !== "status") return json({ error: "Unknown action" }, 400);
  } else if (!trip_id || typeof trip_id !== "string" || !UUID.test(trip_id)) {
    return json({ error: "trip_id is required" }, 400);
  }
  const test_mode = body.test_mode !== false; // default true until vendor cert lands

  // JWT check — caller must be authenticated (validated, not just present).
  const auth = req.headers.get("Authorization");
  if (!auth?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);

  const supabase = createClient(SUPABASE_URL, SERVICE_ROLE);

  const { data: userData, error: userErr } = await supabase.auth.getUser(auth.replace("Bearer ", ""));
  const caller = userData?.user;
  if (userErr || !caller) return json({ error: "Unauthorized" }, 401);

  // Send (or look up) a record that is already queued — e.g. Georgia 3.5.0 XML from ga-pcr.
  if (submission_id) {
    const { data: row, error: rowErr } = await supabase.from("nemsis_submissions")
      .select("id, company_id, destination_state, test_mode, status, payload_xml, ack_xml, endpoint_url")
      .eq("id", submission_id).maybeSingle();
    if (rowErr) return json({ error: "Submission lookup failed" }, 500);
    if (!row) return json({ error: "Submission not found" }, 404);
    const { data: member } = await supabase.from("company_memberships")
      .select("id").eq("user_id", caller.id).eq("company_id", row.company_id).maybeSingle();
    if (!member) return json({ error: "Forbidden" }, 403);
    const { data: co, error: coErr } = await supabase.from("companies")
      .select("id, name, npi, state_ems_agency_number, state_ems_license_state, is_sandbox, creator_test_tenant")
      .eq("id", row.company_id).maybeSingle();
    if (coErr || !co) return json({ error: "Company not resolvable" }, 400);
    if (body.action === "status") {
      if (row.status !== "submitting") return json({ submission_id: row.id, status: row.status }, 200);
      return await checkStatus(supabase, row, co as CompanyRow);
    }
    // "submitting" with no acknowledgment means an earlier send never completed — it may be retried.
    if (row.status === "accepted" || (row.status === "submitting" && row.ack_xml)) {
      return json({ submission_id: row.id, status: row.status, note: "Already sent — not sent again." }, 409);
    }
    if (!row.payload_xml) return json({ error: "This submission has no record to send." }, 409);
    return await transmit(supabase, row.id, row.payload_xml, co as CompanyRow, row.destination_state, row.test_mode);
  }

  // Load trip + patient + company context
  const { data: trip, error: tripErr } = await supabase
    .from("trip_records")
    .select("*, patients:patient_id(*), companies:company_id(*)")
    .eq("id", trip_id)
    .maybeSingle();
  if (tripErr || !trip) return json({ error: "Trip not found" }, 404);

  // Tenant check — caller must belong to the trip's company.
  const { data: membership } = await supabase
    .from("company_memberships")
    .select("id")
    .eq("user_id", caller.id)
    .eq("company_id", trip.company_id)
    .maybeSingle();
  if (!membership) return json({ error: "Forbidden" }, 403);


  const company = trip.companies as CompanyRow | null;
  if (!company) return json({ error: "Company not resolvable" }, 400);
  const state = company.state_ems_license_state ?? "GA";

  // Insert queued submission row up-front so we always have an audit trail,
  // even if XML build or POST fails.
  const { data: submission, error: insErr } = await supabase
    .from("nemsis_submissions")
    .insert({
      company_id: company.id,
      trip_id: trip.id,
      destination_state: state,
      test_mode,
      status: "queued",
    })
    .select("id")
    .single();
  if (insErr || !submission) {
    return json({ error: "Failed to queue submission", detail: insErr?.message }, 500);
  }

  // Assemble the ExportContext (personnel + assigned vehicle) so the exporter
  // can render a full NEMSIS 3.5.1 payload. Missing pieces gracefully degrade
  // to xsi:nil inside the exporter — they never abort submission.
  const { data: vehicle } = trip.truck_id
    ? await supabase.from("trucks")
        .select("id, unit_number, vin, license_plate")
        .eq("id", trip.truck_id)
        .maybeSingle()
    : { data: null } as { data: null };

  const { data: crewRows } = await supabase
    .from("trip_crew_assignments")
    .select("crew_member_id, employees:crew_member_id(full_name, medic_number, certification_level)")
    .eq("trip_id", trip.id);

  const personnel = (crewRows ?? []).map((r: {
    crew_member_id: string;
    employees: { full_name: string | null; medic_number: string | null; certification_level: string | null } | null;
  }) => ({
    crew_member_id: r.crew_member_id,
    full_name: r.employees?.full_name ?? "Unknown",
    state_license_number: r.employees?.medic_number ?? null,
    certification_level: r.employees?.certification_level ?? null,
  }));

  const patient = trip.patients as Record<string, unknown> | null;

  const ctx: ExportContext = {
    agency: {
      npi: company.npi,
      name: company.name,
      state_ems_agency_number: company.state_ems_agency_number,
      state_ems_license_state: company.state_ems_license_state,
    },
    vehicle: vehicle
      ? {
          vehicle_id: (vehicle as { id: string }).id,
          unit_number: (vehicle as { unit_number: string | null }).unit_number,
          vin: (vehicle as { vin: string | null }).vin,
          license_plate: (vehicle as { license_plate: string | null }).license_plate,
        }
      : null,
    personnel,
    state,
    test_mode,
    software: {
      name: "Pod Dispatch",
      version: Deno.env.get("APP_VERSION") ?? "3.5.1",
    },
  };

  const exportInput: PcrExportInput = {
    // eResponse.01 (EMS Agency Number, max 15 chars) is rendered from this field;
    // the state-issued agency ID replaces the internal company id when one is set.
    trip: {
      ...trip,
      company_name: company.name,
      company_id: company.state_ems_agency_number?.trim() || trip.company_id,
    },
    patient,
  };

  let payloadXml: string;
  try {
    payloadXml = buildEmsDataSet(exportInput, ctx);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await supabase.from("nemsis_submissions")
      .update({ status: "error", error_message: `Exporter failed: ${msg}` })
      .eq("id", submission.id);
    return json({ submission_id: submission.id, status: "error", error: msg }, 500);
  }

  // The built XML is always persisted for audit/download, sent or not.
  await supabase.from("nemsis_submissions").update({ payload_xml: payloadXml }).eq("id", submission.id);
  return await transmit(supabase, submission.id, payloadXml, company, state, test_mode);
});

function json(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}