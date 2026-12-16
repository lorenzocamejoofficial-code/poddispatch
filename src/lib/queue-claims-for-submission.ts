/**
 * queueClaimsForSubmission
 * ------------------------
 * Single submit path for ambulance 837P. Takes a list of claim IDs that are
 * already `ready_to_bill` (or equivalent) on the Billing & Claims board,
 * builds an Office Ally–compliant 837P via the validated generator in
 * src/lib/edi-837p-generator.ts, and inserts a row into
 * `claim_submission_queue` so the Railway SFTP worker picks it up on its
 * next poll.
 *
 * This is the ONE path that every "Submit Claim" / "Submit Group" button
 * funnels through — the Pre-Submit Checklist single submit, the Billing &
 * Claims bulk submit, the EDI Export page, and the future auto-queue cron.
 * That guarantees every customer's claim looks like the OATEST file that
 * already passed Office Ally's scrubber.
 */
import { loadVendorSubmitter, VENDOR_SUBMITTER_LOAD_ERROR } from "@/lib/vendor-submitter";
import { supabase } from "@/integrations/supabase/client";
import {
  generateEDI837P,
  generateEDIFilename,
  validateProviderInfo,
  validateSubmitterInfo,
  parseAddressString,
  extractFacilityName,
  type ClaimForEDI,
  type ProviderInfo,
  type SubmitterInfo,
  type ClaimCobInfo,
} from "@/lib/edi-837p-generator";
import { evaluateClaimReadiness, type ReadinessIssue } from "@/lib/claim-readiness";
import { pcsDocumentDatesFor } from "@/lib/pcs-document";
import { loadPcsDocumentIndex } from "@/lib/pcs-document-loader";
import { logAuditEvent } from "@/lib/audit-logger";
import { resolvePayerForClaim, type PayerResolution } from "@/lib/payer-directory-lookup";
import { applyTransportAddresses, loadTransportAddressContext } from "@/lib/claim-transport-address";
import { isSelfPayClass } from "@/lib/payer-class";
import { isTestCompanyRow } from "@/lib/submission-mode";

export interface QueueResult {
  ok: boolean;
  queuedCount: number;
  filename: string | null;
  /** Provider/submitter setup errors that prevented anything from being queued. */
  setupErrors: string[];
  /** Per-claim readiness issues that blocked specific claims. Other claims still queued. */
  blocked: { claimId: string; issues: ReadinessIssue[] }[];
  error?: string;
}

export interface QueueOptions {
  /**
   * @deprecated IGNORED. The envelope is decided solely by company type:
   * sandbox / creator-test company => OATEST (ISA15=T), any real company =>
   * live (ISA15=P). Nothing can override that.
   */
  testMode?: boolean;
}

const EMPTY: QueueResult = { ok: false, queuedCount: 0, filename: null, setupErrors: [], blocked: [] };

export async function queueClaimsForSubmission(
  claimIds: string[],
  companyId: string,
  opts: QueueOptions = {},
): Promise<QueueResult> {
  if (!claimIds.length) {
    return { ...EMPTY, error: "No claims selected" };
  }
  if (!companyId) {
    return { ...EMPTY, error: "Company context missing" };
  }

  // ── 1. Provider (per-tenant) + Submitter (global vendor) ──────────────
  const [{ data: company }, vendorResult] = await Promise.all([
    supabase
      .from("companies")
      .select("name, npi_number, ein_number, state_of_operation, address_street, address_city, address_state, address_zip, is_sandbox, creator_test_tenant")
      .eq("id", companyId)
      .maybeSingle(),
    // Narrow envelope lookup: the vendor settings table is creator-only.
    loadVendorSubmitter(),
  ]);
  if (vendorResult.status === "error") return { ...EMPTY, setupErrors: [VENDOR_SUBMITTER_LOAD_ERROR] };
  const vendor = vendorResult.status === "ok" ? vendorResult.envelope : null;

  const providerInfo: ProviderInfo = {
    npi: (company as any)?.npi_number ?? "",
    tax_id: ((company as any)?.ein_number ?? "").toString().replace(/\D/g, ""),
    organization_name: (company as any)?.name ?? "",
    address: (company as any)?.address_street ?? "",
    city: (company as any)?.address_city ?? "",
    state: (company as any)?.address_state ?? (company as any)?.state_of_operation ?? "",
    zip: (company as any)?.address_zip ?? "",
    phone: "",
  };
  // ── Live vs test is decided SOLELY by company type. ────────────────────
  // Real company (not sandbox, not creator_test_tenant) => ALWAYS live
  // (ISA15=P). Sandbox / creator-test company => ALWAYS OATEST (ISA15=T).
  // Neither opts.testMode nor the global vendor test_mode can flip a real
  // company into a test envelope, and no batch content is inspected.
  const isTestCompany = isTestCompanyRow(company);
  const testMode = isTestCompany;
  const submitterInfo: SubmitterInfo = {
    submitter_id: (vendor as any)?.submitter_id ?? "",
    submitter_name: (vendor as any)?.submitter_name ?? "",
    contact_name: (vendor as any)?.contact_name ?? "",
    contact_phone: ((vendor as any)?.contact_phone ?? "").toString(),
    receiver_id: (vendor as any)?.receiver_id ?? "330897513",
    receiver_name: (vendor as any)?.receiver_name ?? "OFFICE ALLY",
    usage_indicator: testMode ? "T" : "P",
  };

  const setupErrors = [
    ...validateProviderInfo(providerInfo).map(e => `Billing Provider: ${e}`),
    ...validateSubmitterInfo(submitterInfo).map(e => `Vendor Submitter: ${e}`),
  ];
  if (setupErrors.length) return { ...EMPTY, setupErrors };

  // ── 2. Fetch claims + joined trip / patient / leg context ─────────────
  const { data: claimRows, error: claimErr } = await supabase
    .from("claim_records" as any)
    .select("*")
    .in("id", claimIds)
    .eq("company_id", companyId);
  if (claimErr) return { ...EMPTY, error: claimErr.message };
  const claims = (claimRows ?? []) as any[];
  if (!claims.length) return { ...EMPTY, error: "No matching claims in your company scope" };

  const tripIds = [...new Set(claims.map(c => c.trip_id).filter(Boolean))];
  const patientIds = [...new Set(claims.map(c => c.patient_id).filter(Boolean))];
  const primaryClaimIds = [...new Set(claims.map(c => c.original_claim_id).filter(Boolean))] as string[];

  const [{ data: trips }, { data: patients }] = await Promise.all([
    tripIds.length
      ? supabase
          .from("trip_records")
          .select("id, loaded_miles, bed_confined, requires_monitoring, stretcher_placement, oxygen_during_transport, weight_lbs, pickup_location, destination_location, assessment_json, leg_id, leg:scheduling_legs!trip_records_leg_id_fkey(is_oneoff, oneoff_name, oneoff_dob, oneoff_primary_payer, oneoff_member_id, oneoff_sex, oneoff_pickup_address)")
          .in("id", tripIds)
      : Promise.resolve({ data: [] as any[] }),
    patientIds.length
      ? supabase
          .from("patients")
          .select("id, first_name, last_name, dob, sex, weight_lbs, member_id, primary_payer, pickup_address, pcs_on_file, pcs_physician_npi, pcs_physician_name, facility_id, prior_auth_utn, prior_auth_period_start, prior_auth_period_end, pcs_signed_date, pcs_expiration_date, standing_order, recurrence_days, hospice_enrolled, hospice_election_date, terminal_illness_icd")
          .in("id", patientIds)
      : Promise.resolve({ data: [] as any[] }),
  ]);

  const pcsDocs = await loadPcsDocumentIndex(companyId, [...patientIds, ...tripIds]);

  const tripMap: Record<string, any> = {};
  (trips ?? []).forEach((t: any) => { tripMap[t.id] = t; });
  const patMap: Record<string, any> = {};
  (patients ?? []).forEach((p: any) => { patMap[p.id] = p; });

  // ── 2b. COB context for secondary claims ─────────────────────────────
  // Only loaded when at least one selected claim is a secondary (has
  // original_claim_id). We fetch the primary claim_records + their
  // claim_payments so we can replay the adjudication into Loop 2320.
  const cobByClaimId: Record<string, ClaimCobInfo> = {};
  if (primaryClaimIds.length) {
    const [{ data: primaries }, { data: primPays }] = await Promise.all([
      supabase
        .from("claim_records" as any)
        .select("id, payer_name, payer_type, member_id, patient_id, status, run_date")
        .in("id", primaryClaimIds),
      supabase
        .from("claim_payments" as any)
        .select("claim_record_id, amount, payment_date, applied_at, cas_adjustments, adjustment_codes")
        .in("claim_record_id", primaryClaimIds),
    ]);
    const primById: Record<string, any> = {};
    (primaries ?? []).forEach((p: any) => { primById[p.id] = p; });
    const paysByClaim: Record<string, any[]> = {};
    (primPays ?? []).forEach((p: any) => {
      (paysByClaim[p.claim_record_id] ||= []).push(p);
    });

    for (const sec of claims) {
      const primId = sec.original_claim_id;
      if (!primId) continue;
      const prim = primById[primId];
      const pays = paysByClaim[primId] || [];
      if (!prim) throw new Error(`Secondary claim ${sec.id}: primary ${primId} not found.`);
      if (prim.status !== "paid" && prim.status !== "denied") {
        throw new Error(`Secondary claim ${sec.id}: primary must be paid or denied (currently ${prim.status}).`);
      }
      if (!pays.length) {
        throw new Error(`Secondary claim ${sec.id}: primary ${primId} has no claim_payments, cannot emit COB.`);
      }
      if (!prim.payer_name && !prim.payer_type) {
        throw new Error(`Secondary claim ${sec.id}: primary payer info missing on ${primId}.`);
      }

      const sumPaid = pays.reduce((s, p) => s + Number(p.amount || 0), 0);
      const lastPaid = [...pays].sort((a, b) =>
        String(b.payment_date || b.applied_at).localeCompare(String(a.payment_date || a.applied_at)))[0];
      const adjDate = (lastPaid?.payment_date || (lastPaid?.applied_at || "").slice(0, 10)) || sec.run_date;

      // Aggregate CAS triplets across all payment events on the primary,
      // grouping by group_code then summing within (group_code,reason_code).
      const groupMap = new Map<string, Map<string, number>>();
      for (const p of pays) {
        const arr: any[] = Array.isArray(p.cas_adjustments) ? p.cas_adjustments : [];
        for (const a of arr) {
          if (!a?.group_code || !a?.reason_code) continue;
          const inner = groupMap.get(a.group_code) || new Map<string, number>();
          inner.set(a.reason_code, (inner.get(a.reason_code) || 0) + Number(a.amount || 0));
          groupMap.set(a.group_code, inner);
        }
      }
      const cas_groups = [...groupMap.entries()].map(([group_code, inner]) => ({
        group_code,
        adjustments: [...inner.entries()].map(([reason_code, amount]) => ({ reason_code, amount })),
      }));

      const pat = patMap[sec.patient_id] || {};
      const subAddr = parseAddressString(String(pat.pickup_address ?? ""));
      // COB primary payer MUST resolve to a real Office Ally payer ID via
      // payer_directory. No hardcoded "MEDICARE"/"MEDICAID" fallback — Loop
      // 2330B is required to carry a real PI value and the generator now
      // throws if it doesn't.
      const primResolution = await resolvePayerForClaim({
        company_id: companyId,
        payer_name: prim.payer_name,
        payer_type: prim.payer_type,
      });
      if (primResolution.ok === false) {
        const reason = primResolution.reason;
        const detail = primResolution.detail ?? "";
        throw new Error(
          `Secondary claim ${sec.id}: primary payer (${prim.payer_name || prim.payer_type}) ` +
          `not resolvable in payer_directory, ${reason}` +
          (detail ? ` (${detail})` : "")
        );
      }
      const primPayerName = primResolution.payer_name;
      const primPayerId = primResolution.oa_payer_id;

      cobByClaimId[sec.id] = {
        rel_code: "18", // Self — typical NEMT case
        group_number: "",
        group_name: "",
        // SBR09 for the COB primary payer comes from payer_directory via the
        // resolver above — never derived from payer_type. This is the same
        // architectural fix as the primary-claim path; see edi-837p-generator
        // VALID_FILING_INDICATORS.
        claim_filing_indicator: primResolution.claim_filing_indicator,
        paid_amount: Number(sumPaid.toFixed(2)),
        adjudication_date: adjDate,
        cas_groups,
        subscriber: {
          last: (pat.last_name || "UNKNOWN").toUpperCase(),
          first: (pat.first_name || "UNKNOWN").toUpperCase(),
          member_id: prim.member_id || pat.member_id || "UNKNOWN",
          address: subAddr.street || String(pat.pickup_address ?? ""),
          city: subAddr.city || "",
          state: subAddr.state || "",
          zip: subAddr.zip || "",
        },
        payer: { name: primPayerName.toUpperCase(), payer_id: primPayerId },
      };
    }
  }

  // ── 3. Facility lookup (drives G/J modifiers + dest address resolution) ─
  const candidateNames = new Set<string>();
  claims.forEach(c => {
    const trip = tripMap[c.trip_id] || {};
    const o = extractFacilityName(trip.pickup_location);
    const d = extractFacilityName(trip.destination_location);
    if (o) candidateNames.add(o);
    if (d) candidateNames.add(d);
    if (!c.destination_address && trip.destination_location) candidateNames.add(trip.destination_location);
  });
  const facilityIds = [...new Set(Object.values(patMap).map((p: any) => p?.facility_id).filter(Boolean))] as string[];
  const facById: Record<string, any> = {};
  const facByName: Record<string, any> = {};
  const facAddrMap: Record<string, string> = {};
  /** Normalize address strings for fuzzy match: lowercase, collapse spaces,
   *  strip trailing punctuation. Used to back-stop name-based facility
   *  lookup when trip.pickup_location / destination_location is stored as a
   *  raw address (no "Name Address" prefix). Without this back-stop a
   *  dialysis-origin return leg resolves to substring-only "D" instead of
   *  the freestanding-J / hospital-based-G letter held in the facility row. */
  const normAddr = (s: string | null | undefined) =>
    (s || "").toLowerCase().replace(/\s+/g, " ").replace(/[.,]+$/g, "").trim();
  const facByAddr: Record<string, any> = {};
  if (facilityIds.length || candidateNames.size) {
    const orParts: string[] = [];
    if (facilityIds.length) orParts.push(`id.in.(${facilityIds.join(",")})`);
    if (candidateNames.size) {
      const csv = [...candidateNames].map(n => `"${n.replace(/"/g, "")}"`).join(",");
      orParts.push(`name.in.(${csv})`);
    }
    const { data: facs } = await supabase
      .from("facilities" as any)
      .select("id, name, address, facility_type, dialysis_subtype")
      .eq("company_id", companyId)
      .or(orParts.join(","));
    (facs ?? []).forEach((f: any) => {
      facById[f.id] = f;
      facByName[f.name] = f;
      if (f.address) facAddrMap[f.name] = f.address;
      if (f.address) facByAddr[normAddr(f.address)] = f;
    });
  }
  // Always hydrate dialysis facilities for this company so address-based
  // lookup works for return legs where origin = dialysis (round-trip).
  // Cheap: real fleets have ≤10 dialysis facilities.
  const { data: dialysisFacs } = await supabase
    .from("facilities" as any)
    .select("id, name, address, facility_type, dialysis_subtype")
    .eq("company_id", companyId)
    .eq("facility_type", "dialysis");
  (dialysisFacs ?? []).forEach((f: any) => {
    facById[f.id] = facById[f.id] ?? f;
    facByName[f.name] = facByName[f.name] ?? f;
    if (f.address) facByAddr[normAddr(f.address)] = facByAddr[normAddr(f.address)] ?? f;
  });
  const metaFromFacility = (f: any) =>
    f ? { facility_type: f.facility_type, dialysis_subtype: f.dialysis_subtype ?? null } : null;

  // ── 4. Build ClaimForEDI[] + validate ──────────────────────────────────
  // Shared pickup/drop-off address resolution (same helper as the download path).
  const addressCtx = await loadTransportAddressContext(companyId, claims.map((c: any) => c.trip_id));
  const ediClaims: ClaimForEDI[] = [];
  const blocked: { claimId: string; issues: ReadinessIssue[] }[] = [];
  const acceptedClaimIds: string[] = [];
  /** Claim IDs blocked specifically because their payer wasn't in the
   *  directory. We persist claim_status='blocked_payer_mapping' + a readable
   *  blocked_reason on these so the biller sees them in the work queue. */
  const payerBlocked: { claimId: string; reason: string; detail: string }[] = [];

  for (const c of claims) {
    const trip = tripMap[c.trip_id] || {};
    const pat = patMap[c.patient_id] || {};
    const leg = trip.leg as any;
    const isOneoff = !c.patient_id && leg?.is_oneoff;
    const oneoffName = leg?.oneoff_name ?? "";
    const oneoffParts = oneoffName.trim().split(/\s+/);
    const patientFirst = pat.first_name ?? (isOneoff ? (oneoffParts[0] ?? "") : "");
    const patientLast = pat.last_name ?? (isOneoff ? (oneoffParts.slice(1).join(" ") || (oneoffParts[0] ?? "")) : "");

    const rawPatientAddr = String(pat.pickup_address ?? (isOneoff ? leg?.oneoff_pickup_address : "") ?? "").trim();
    const parsedPat = parseAddressString(rawPatientAddr);

    const claimOriginAddr = c.origin_address || trip.pickup_location || rawPatientAddr || null;
    const claimDestAddr =
      c.destination_address ||
      (trip.destination_location && facAddrMap[trip.destination_location] ? facAddrMap[trip.destination_location] : null) ||
      trip.destination_location ||
      null;

    const originFacByName = facByName[extractFacilityName(trip.pickup_location) || ""] || null;
    const destFacByName = facByName[extractFacilityName(trip.destination_location) || ""] || null;
    // Address-based fallback for raw-address pickup/destination strings
    // (no facility name prefix). Critical for dialysis return legs.
    const originFacByAddr = originFacByName ? null : (facByAddr[normAddr(trip.pickup_location)] || null);
    const destFacByAddr = destFacByName ? null : (facByAddr[normAddr(trip.destination_location)] || null);
    const standingFac = pat?.facility_id ? facById[pat.facility_id] : null;
    let originMeta = metaFromFacility(originFacByName ?? originFacByAddr);
    let destMeta = metaFromFacility(destFacByName ?? destFacByAddr);
    if (standingFac) {
      if (!originFacByName && !originFacByAddr && destFacByName && destFacByName.id !== standingFac.id) {
        originMeta = metaFromFacility(standingFac);
      }
      if (!destFacByName && !destFacByAddr && originFacByName && originFacByName.id !== standingFac.id) {
        destMeta = metaFromFacility(standingFac);
      }
    }

    // ── Resolve payer via directory BEFORE building the envelope. ────────
    // No hardcoded MEDICARE/MEDICAID/payer_name fallbacks. If the directory
    // can't resolve it, the claim is marked blocked_payer_mapping below and
    // never reaches the generator.
    const payerResolution: PayerResolution = await resolvePayerForClaim({
      company_id: companyId,
      payer_name: c.payer_name,
      payer_type: c.payer_type,
    });

    const ecRaw: ClaimForEDI = {
      claim_id: c.id,
      company_id: companyId,
      patient_name: `${patientLast || "UNKNOWN"}, ${patientFirst || "UNKNOWN"}`,
      patient_dob: (pat.dob ?? (isOneoff ? leg?.oneoff_dob : null)) ?? "1900-01-01",
      patient_sex: (pat.sex ?? (isOneoff ? leg?.oneoff_sex : null)) ?? null,
      patient_address: parsedPat.street || rawPatientAddr,
      patient_city: parsedPat.city || "",
      patient_state: parsedPat.state || providerInfo.state || "",
      patient_zip: parsedPat.zip || c.origin_zip || "",
      member_id: pat.member_id || c.member_id || (isOneoff ? leg?.oneoff_member_id ?? "" : "") || "UNKNOWN",
      // Project the resolved directory row (or empty strings on failure — the
      // payer_directory readiness gate will block it before generation).
      payer_name: payerResolution.ok ? payerResolution.payer_name : (c.payer_name || ""),
      payer_id:   payerResolution.ok ? payerResolution.oa_payer_id : "",
      payer_type: payerResolution.ok ? (payerResolution.payer_type || c.payer_type || "") : (c.payer_type || ""),
      // Project the resolved X12 SBR09 indicator. Empty when resolution
      // failed — the readiness gate above marks the claim
      // blocked_payer_mapping and prevents it from reaching the generator.
      claim_filing_indicator: payerResolution.ok ? payerResolution.claim_filing_indicator : "",
      run_date: c.run_date,
      hcpcs_codes: c.hcpcs_codes || ["A0428"],
      hcpcs_modifiers: c.hcpcs_modifiers || [],
      total_charge: c.total_charge || 0,
      base_charge: c.base_charge || 0,
      mileage_charge: c.mileage_charge || 0,
      loaded_miles: trip.loaded_miles || 0,
      origin_type: c.origin_type,
      destination_type: c.destination_type,
      origin_address: claimOriginAddr,
      origin_city: c.origin_city || "",
      origin_state: c.origin_state || providerInfo.state || null,
      origin_zip: c.origin_zip,
      destination_address: claimDestAddr,
      destination_city: c.destination_city || "",
      destination_state: c.destination_state || providerInfo.state || null,
      destination_zip: c.destination_zip,
      diagnosis_codes: [],
      auth_number: c.auth_number,
      icd10_codes: c.icd10_codes || [],
      origin_facility_meta: originMeta,
      destination_facility_meta: destMeta,
      bed_confined: !!trip.bed_confined,
      requires_monitoring: !!trip.requires_monitoring,
      stretcher_placement: trip.stretcher_placement || null,
      oxygen_required: !!trip.oxygen_during_transport,
      weight_lbs: trip.weight_lbs || pat.weight_lbs || null,
      pickup_facility_name: extractFacilityName(claimOriginAddr) || null,
      dropoff_facility_name:
        (trip.destination_location && facAddrMap[trip.destination_location]
          ? trip.destination_location
          : extractFacilityName(claimDestAddr)) || null,
      pcs_physician_name: c.pcs_physician_name ?? pat.pcs_physician_name ?? null,
      pcs_physician_npi: c.pcs_physician_npi ?? pat.pcs_physician_npi ?? null,
      pcs_certification_date: c.pcs_certification_date ?? null,
      pcs_diagnosis: c.pcs_diagnosis ?? null,
      pcs_on_file: !!pat.pcs_on_file,
      chief_complaint: c.chief_complaint ?? null,
      primary_impression: c.primary_impression ?? null,
      chief_complaint_other: (trip.assessment_json || {})?.chief_complaint_other ?? null,
      primary_impression_other: (trip.assessment_json || {})?.primary_impression_other ?? null,
      cob: cobByClaimId[c.id] ?? null,
    };
    const ec: ClaimForEDI = applyTransportAddresses(ecRaw, { id: c.trip_id, ...trip }, addressCtx);

    const issues = evaluateClaimReadiness({
      claim: {
        ...ec,
        id: c.id,
        trip_id: c.trip_id,
        patient_id: c.patient_id,
        hospice_unrelated_to_terminal: c.hospice_unrelated_to_terminal ?? false,
        created_at: c.created_at ?? null,
        is_simulated: c.is_simulated ?? null,
      },
      pcsDocument: { uploadDates: pcsDocumentDatesFor(pcsDocs, c.patient_id, c.trip_id) },
      billingState: providerInfo.state,
      checkTransportAddresses: true,
      payerResolution,
      patient: {
        prior_auth_utn: pat.prior_auth_utn ?? null,
        prior_auth_period_start: pat.prior_auth_period_start ?? null,
        prior_auth_period_end: pat.prior_auth_period_end ?? null,
        standing_order: pat.standing_order ?? null,
        recurrence_days: pat.recurrence_days ?? null,
        hospice_enrolled: pat.hospice_enrolled ?? null,
        hospice_election_date: pat.hospice_election_date ?? null,
        terminal_illness_icd: pat.terminal_illness_icd ?? null,
        pcs_on_file: pat.pcs_on_file ?? null,
        pcs_signed_date: pat.pcs_signed_date ?? null,
        pcs_expiration_date: pat.pcs_expiration_date ?? null,
      },

      transport: {
        destination_facility_type: destMeta?.facility_type ?? null,
      },
    }).filter(x => x.severity === "block");

    // Self-pay / private-pay is billed directly to the patient. It is never
    // transmitted to Office Ally, Medicare or Medicaid.
    // Reads the claim's own payer_class; the legacy text is re-normalized
    // through the same vocabulary so a blank payer_class can never let a
    // self-pay claim through.
    if (isSelfPayClass(c.payer_class, c.payer_type, c.payer_name)) {
      issues.push({
        field: "payer_type",
        severity: "block",
        message: "Self-pay / private-pay claims are billed directly to the patient and are not submitted to insurance.",
      } as ReadinessIssue);
    }

    // No charge-master rate for this payer — a $0 claim must not be sent.
    if (typeof c.rate_flag === "string" && c.rate_flag.startsWith("missing_rate")) {
      issues.push({
        field: "total_charge",
        severity: "block",
        message: "No charge-master rate exists for this claim's payer. Add the rate in Charge Master, then re-price the claim.",
      } as ReadinessIssue);
    }

    // A simulated (practice) claim must never ride out in a live company's
    // file. We block the individual claim instead of flipping the whole
    // batch to a test envelope — the rest of the batch still goes live.
    if (!isTestCompany && c.is_simulated === true) {
      issues.push({
        field: "is_simulated",
        severity: "block",
        message: "This is a practice/simulated claim and cannot be submitted from a live company. Delete it or move it to the sandbox company.",
      } as ReadinessIssue);
    }
    if (issues.length) {
      blocked.push({ claimId: c.id, issues });
      if (payerResolution.ok === false) {
        payerBlocked.push({
          claimId: c.id,
          reason: payerResolution.reason,
          detail: payerResolution.detail ?? "",
        });
      }
    } else {
      ediClaims.push(ec);
      acceptedClaimIds.push(c.id);
    }
  }

  // Persist blocked_payer_mapping status + blocked_reason for every claim
  // that failed payer resolution. These claims do NOT get queued — the
  // biller has to add the payer to the directory and retry.
  if (payerBlocked.length) {
    for (const pb of payerBlocked) {
      await supabase
        .from("claim_records" as any)
        .update({
          status: "blocked_payer_mapping",
          blocked_reason: `payer_resolution: ${pb.reason}${pb.detail ? ` - ${pb.detail}` : ""}`,
        } as any)
        .eq("id", pb.claimId)
        .eq("company_id", companyId);
    }
  }

  if (!ediClaims.length) {
    return { ...EMPTY, blocked, error: "All selected claims blocked by validation" };
  }

  // ── 5. Generate + queue ────────────────────────────────────────────────
  const ediContent = generateEDI837P(
    ediClaims,
    new Map<string, ProviderInfo>([[companyId, providerInfo]]),
    submitterInfo,
  );
  const filename = generateEDIFilename(testMode);

  const { error: queueErr } = await supabase
    .from("claim_submission_queue" as any)
    .insert({
      company_id: companyId,
      claim_ids: acceptedClaimIds,
      filename,
      edi_content: ediContent,
      is_test: testMode,
      status: "pending",
    } as any);
  if (queueErr) return { ...EMPTY, blocked, error: queueErr.message };

  const now = new Date().toISOString();
  await supabase
    .from("claim_records" as any)
    .update({
      status: "submitted",
      submitted_at: now,
      exported_at: now,
      is_test_submission: testMode,
    } as any)
    .in("id", acceptedClaimIds);

  await logAuditEvent({
    action: "edi_837p_queued_for_sftp",
    tableName: "claim_submission_queue",
    notes: `Queued ${acceptedClaimIds.length} claim(s) as ${filename}${testMode ? " [TEST]" : ""}`,
    newData: { claim_ids: acceptedClaimIds, filename, test_mode: testMode },
  });

  return {
    ok: true,
    queuedCount: acceptedClaimIds.length,
    filename,
    setupErrors: [],
    blocked,
  };
}