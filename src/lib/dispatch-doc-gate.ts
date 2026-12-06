/**
 * Loads the inputs for evaluateDispatchDocuments for one scheduled leg and
 * returns its issues plus flag-only covered origin/destination advice.
 * Reads only; scoped to the active company. On a read failure it returns a
 * single flag (never silently passes, never hard-blocks on our own error).
 */
import { supabase } from "@/integrations/supabase/client";
import { getActiveCompanyId, NO_COMPANY } from "@/lib/company-scope";
import { evaluateDispatchDocuments, type DocIssue, type DispatchDocResult, type PriorAuthState } from "@/lib/document-sufficiency";
import { isPcsRequiredByTransport, PCS_REQUIRED_TRANSPORT_KINDS } from "@/lib/claim-readiness";
import { normalizeTransportKind } from "@/lib/transport-vocabulary";
import { countRsnatRoundTrips } from "@/lib/rsnat-trip-count";
import { evaluateCoveredOriginDestination } from "@/lib/covered-od";
import { locationTypeCode } from "@/lib/ambulance-modifier";

export interface GateLeg {
  id: string;
  patient_id: string | null;
  leg_type: string | null;
  trip_type?: string | null;
  transport_kind?: string | null;
  is_oneoff?: boolean | null;
  origin_type?: string | null;
  destination_type?: string | null;
}

const shift = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export async function loadDispatchDocCheck(leg: GateLeg, runDate: string): Promise<DispatchDocResult> {
  if (leg.is_oneoff || !leg.patient_id) return { level: "ok", issues: [], checklistConfigured: false };
  try {
    const companyId = (await getActiveCompanyId()) ?? NO_COMPANY;
    const [pRes, paRes, itemsRes, statusRes] = await Promise.all([
      supabase.from("patients").select("payer_class, primary_payer, transport_type, pcs_on_file, pcs_signed_date, pcs_physician_name, pcs_physician_npi, prior_auth_utn, prior_auth_period_start, prior_auth_period_end, prior_auth_trips_authorized")
        .eq("company_id", companyId).eq("id", leg.patient_id).maybeSingle(),
      supabase.from("prior_auth_requests").select("status, utn, window_start, window_end, authorized_round_trips")
        .eq("company_id", companyId).eq("patient_id", leg.patient_id).order("created_at", { ascending: false }).limit(1),
      supabase.from("document_checklist_items").select("id, label, severity, applies_to_transport_kind, applies_to_payer_class")
        .eq("company_id", companyId).eq("active", true),
      supabase.from("patient_checklist_status").select("item_id, satisfied").eq("company_id", companyId).eq("patient_id", leg.patient_id),
    ]);
    const err = pRes.error ?? paRes.error ?? itemsRes.error ?? statusRes.error;
    if (err || !pRes.data) throw err ?? new Error("patient not found");
    const p = pRes.data as any;
    const kind = normalizeTransportKind(leg.transport_kind ?? leg.trip_type ?? p.transport_type ?? "");
    const payerClass = String(p.payer_class ?? "").toLowerCase();
    const claimShape: any = { payer_type: payerClass, payer_class: payerClass, transport_kind: kind, trip_type: leg.trip_type, hcpcs_codes: [] };
    const pcsRequired = isPcsRequiredByTransport(claimShape);
    // Repetitive scheduled = recurring (non-one-off) scheduled kinds; IFT is non-repetitive.
    const rsnatApplies = payerClass === "medicare" && !!kind && kind !== "ift" && PCS_REQUIRED_TRANSPORT_KINDS.has(kind);

    const req = (paRes.data ?? [])[0] as any;
    let priorAuth: PriorAuthState | null = null;
    if (req) {
      priorAuth = { status: req.status === "draft" || req.status === "withdrawn" ? "none" : req.status, hasUtn: !!req.utn, windowStart: req.window_start, windowEnd: req.window_end, authorizedRoundTrips: req.authorized_round_trips };
    } else if (p.prior_auth_utn) {
      // Existing chart fields predate PA tracking; a recorded UTN is treated as affirmed.
      priorAuth = { status: "affirmed", hasUtn: true, windowStart: p.prior_auth_period_start, windowEnd: p.prior_auth_period_end, authorizedRoundTrips: p.prior_auth_trips_authorized };
    }

    let used = 0;
    if (rsnatApplies) {
      const start = priorAuth?.status === "affirmed" && priorAuth.windowStart ? priorAuth.windowStart : shift(runDate, -59);
      used = (await countRsnatRoundTrips(leg.patient_id, start, runDate, runDate)) + (String(leg.leg_type).toUpperCase() === "A" ? 1 : 0);
    }

    const statuses = new Map(((statusRes.data ?? []) as any[]).map((s) => [s.item_id, !!s.satisfied]));
    const items = ((itemsRes.data ?? []) as any[]).filter((i) =>
      (!i.applies_to_transport_kind || i.applies_to_transport_kind === kind) &&
      (!i.applies_to_payer_class || i.applies_to_payer_class === payerClass));

    const result = evaluateDispatchDocuments({
      runDate,
      pcsRequired,
      pcs: {
        present: !!p.pcs_on_file,
        signed: p.pcs_on_file ? !!p.pcs_signed_date : null,
        sectionsComplete: p.pcs_on_file ? !!(p.pcs_physician_name && p.pcs_physician_npi) : null,
        signerCredentialed: null,
        certificationDate: p.pcs_signed_date,
      },
      rsnatApplies,
      priorAuth,
      roundTripsUsedIncludingThis: used,
      checklist: items.length ? items.map((i) => ({ id: i.id, label: i.label, severity: i.severity, satisfied: statuses.get(i.id) === true })) : null,
    });

    if (payerClass === "medicare") {
      const od = evaluateCoveredOriginDestination(leg.origin_type ? locationTypeCode(leg.origin_type) : null, leg.destination_type ? locationTypeCode(leg.destination_type) : null);
      if (od.covered === false) {
        // FLAG-ONLY until compliance signs off on the covered list.
        result.issues.push({ code: "od_not_covered", level: "flag", message: `${od.reason} (${od.citation})` });
        if (result.level === "ok") result.level = "flag";
      }
    }
    return result;
  } catch {
    const issue: DocIssue = { code: "doc_check_unavailable", level: "flag", message: "Document check could not load. Verify PCS and prior authorization manually." };
    return { level: "flag", issues: [issue], checklistConfigured: false };
  }
}
