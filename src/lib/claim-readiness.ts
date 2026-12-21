/**
 * Single source of truth for claim readiness.
 *
 * Replaces / consolidates ad-hoc validation that previously lived in:
 *   - src/pages/Scheduling.tsx handleCreate()
 *   - src/lib/pcr-field-requirements.ts getRequiredFieldsForCard()
 *   - src/lib/edi-837p-generator.ts validateClaimForEDI()
 *
 * The existing exports stay; they now delegate to evaluateClaimReadiness so
 * behavior at the export gate is unchanged.
 */
import { ambulanceLocationParts, parseAddressString, timelyFilingDays, type ClaimForEDI } from "./edi-837p-generator";
import type { PayerResolution } from "./payer-directory-lookup";
import { describePayerBlock, payerBlockIsChartFix, PAYER_DIRECTORY_PATH } from "./payer-directory-rules";
import { locationTypeCode, dialysisSubtypeUnconfirmed } from "./ambulance-modifier";
import { isValidMbi } from "./mbi";
import { normalizeTransportKind } from "./transport-vocabulary";
import { evaluatePcsConsistency } from "./pcs-consistency";
import { evaluatePcsDocument, PCS_DOCUMENT_FIELD } from "./pcs-document";

export type ReadinessStage = "scheduling" | "pcr" | "biller" | "export";
export type ReadinessSeverity = "block" | "warn";

export interface ReadinessIssue {
  field: string;
  severity: ReadinessSeverity;
  stage: ReadinessStage;
  message: string;
  fixPath?: string;
  fixLabel?: string;
}

export interface ReadinessInputs {
  claim: Partial<ClaimForEDI> & {
    id?: string;
    patient_id?: string | null;
    trip_id?: string | null;
    patient_pickup_address?: string | null;
    /** True when the trip's pickup address comes from the scheduling leg
     *  (one-off run) rather than a patient record. Drives ZIP fix routing. */
    is_oneoff?: boolean | null;
    /** Biller confirmation that this hospice patient's transport is
     *  unrelated to the terminal illness — clears the Medicare-vs-hospice
     *  block (Rule 3a). */
    hospice_unrelated_to_terminal?: boolean | null;
    /** claim_records.created_at / is_simulated — decide whether a missing
     *  signed PCS document blocks (new claims) or only flags (older/test). */
    created_at?: string | null;
    is_simulated?: boolean | null;
  };
  /** Uploaded signed-PCS documents for this claim's patient / trip.
   *  Omitted = caller does not check documents (rule skipped);
   *  uploadDates null = the lookup failed (reported as unverified). */
  pcsDocument?: { uploadDates: string[] | null };
  billingState?: string | null;
  /**
   * Set by every 837P gate (download, queue, submit) AFTER the claim's pickup
   * and drop-off addresses were resolved (see claim-transport-address.ts).
   * When true, a pickup or drop-off without street, city, state and ZIP is a
   * hard block — the file never carries an incomplete Loop 2310E / 2310F.
   */
  checkTransportAddresses?: boolean;
  /**
   * Result of resolvePayerForClaim() for this claim, computed upstream by the
   * queue layer (see queue-claims-for-submission.ts). When present, drives the
   * payer-directory readiness gate — a failed resolution becomes a hard block
   * BEFORE EDI generation. evaluateClaimReadiness stays synchronous; the async
   * resolve happens in the queue path that already has to await Supabase.
   */
  payerResolution?: PayerResolution;
  /** Optional patient-record context for biller-stage pre-submission checks
   *  (RSNAT prior auth, future hospice rules). Additive — when omitted,
   *  patient-derived biller checks are skipped (no behavior change for
   *  callers that haven't migrated). */
  patient?: {
    prior_auth_utn?: string | null;
    prior_auth_period_start?: string | null;
    prior_auth_period_end?: string | null;
    standing_order?: boolean | null;
    recurrence_days?: number[] | null;
    hospice_enrolled?: boolean | null;
    hospice_election_date?: string | null;
    terminal_illness_icd?: string | null;
    /** patients.mobility — what the PCS / chart says the patient requires. */
    mobility?: string | null;
    default_bed_confined?: boolean | null;
    /** Date the physician signed the PCS (42 CFR 410.40(d) 60-day clock). */
    pcs_signed_date?: string | null;
    /** Denormalized signed_date + 60 days, maintained by the patient form. */
    pcs_expiration_date?: string | null;
    pcs_on_file?: boolean | null;
  } | null;

  /** Optional transport / scheduling context for biller-stage checks.
   *  destination_facility_type is the resolved facilities.facility_type
   *  (e.g. "dialysis") for the destination of this run. */
  transport?: {
    destination_facility_type?: string | null;
    standing_order?: boolean | null;
    recurrence_days?: number[] | null;
    /** trip_records.patient_mobility (or the one-off leg mobility). */
    patient_mobility?: string | null;
    stretcher_required?: boolean | null;
    bed_confined?: boolean | null;
  } | null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const isIso = (v: unknown): v is string => typeof v === "string" && ISO_DATE.test(v);
/** Whole days between two ISO dates (b - a). UTC-anchored, no TZ drift. */
const daysBetween = (a: string, b: string): number =>
  Math.round(
    (new Date(b + "T00:00:00Z").getTime() - new Date(a + "T00:00:00Z").getTime()) / 86400000,
  );

/** 42 CFR 410.40(d): the Physician Certification Statement must be dated
 *  within 60 days of the date of service for scheduled, non-emergency
 *  ambulance transport. */
export const PCS_VALIDITY_DAYS = 60;

export type PcsWindowStatus = "ok" | "missing" | "expired" | "signed_after_dos";

export interface PcsWindowResult {
  status: PcsWindowStatus;
  /** Days between the PCS signature and the date of service. */
  ageDays: number | null;
  /** The signature date the evaluation used. */
  referenceSignedDate: string | null;
  /** Last date of service this PCS can still cover. */
  validThrough: string | null;
  message: string;
}

/**
 * Evaluate the PCS 60-day window for one date of service.
 *
 * A claim-specific biller certification date is an immutable snapshot for
 * that date of service and therefore takes precedence over the patient chart.
 * The chart date is only a fallback for claims that do not yet have their own
 * certification date. This prevents a later PCS renewal on a recurring
 * patient's chart from invalidating older, not-yet-billed trips.
 */
export function evaluatePcsWindow(input: {
  patientSignedDate?: string | null;
  billerCertificationDate?: string | null;
  patientExpirationDate?: string | null;
  runDate?: string | null;
}): PcsWindowResult {
  const billerSigned = isIso(input.billerCertificationDate)
    ? input.billerCertificationDate
    : null;
  const patientSigned = isIso(input.patientSignedDate) ? input.patientSignedDate : null;
  const signed = billerSigned ?? patientSigned;
  const runDate = isIso(input.runDate) ? input.runDate : null;

  if (!signed) {
    return {
      status: "missing",
      ageDays: null,
      referenceSignedDate: null,
      validThrough: null,
      message: "No PCS signature date on file.",
    };
  }

  const validThroughMs =
    new Date(signed + "T00:00:00Z").getTime() + PCS_VALIDITY_DAYS * 86400000;
  const validThrough = new Date(validThroughMs).toISOString().slice(0, 10);

  if (!runDate) {
    return {
      status: "ok",
      ageDays: null,
      referenceSignedDate: signed,
      validThrough,
      message: `PCS signed ${signed}, valid for dates of service through ${validThrough}.`,
    };
  }

  const ageDays = daysBetween(signed, runDate);

  if (ageDays < 0) {
    return {
      status: "signed_after_dos",
      ageDays,
      referenceSignedDate: signed,
      validThrough,
      message: `PCS is dated ${signed}, after the date of service ${runDate}. A certification cannot post-date the transport it certifies.`,
    };
  }

  // An explicit chart expiration date wins when it is earlier than the
  // computed 60-day ceiling (e.g. physician limited the certification).
  // The patient expiration belongs to the chart PCS. A claim-specific PCS may
  // represent a different certification period, so its 60-day window must not
  // be shortened by a later chart renewal's expiration date.
  const explicitExp = !billerSigned && isIso(input.patientExpirationDate)
    ? input.patientExpirationDate
    : null;
  const effectiveThrough = explicitExp && explicitExp < validThrough ? explicitExp : validThrough;

  if (runDate > effectiveThrough) {
    return {
      status: "expired",
      ageDays,
      referenceSignedDate: signed,
      validThrough: effectiveThrough,
      message: `PCS signed ${signed} expired ${effectiveThrough} — the date of service ${runDate} is ${ageDays} days after signature (CMS allows ${PCS_VALIDITY_DAYS}). Obtain a new physician certification before billing.`,
    };
  }

  return {
    status: "ok",
    ageDays,
    referenceSignedDate: signed,
    validThrough: effectiveThrough,
    message: `PCS signed ${signed}, valid through ${effectiveThrough}.`,
  };
}

export type RsnatAuthStatus = "ok" | "missing" | "expired" | "not_yet_effective";

export interface RsnatAuthResult {
  status: RsnatAuthStatus;
  utn: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  /** Days until the auth period ends relative to the date of service. */
  daysToExpiry: number | null;
  message: string;
}

/**
 * Evaluate the RSNAT prior-authorization (UTN) coverage for one date of
 * service. The UTN must exist AND the date of service must fall inside the
 * authorized period — an auth that starts after the run, or ended before it,
 * does not cover the trip and the MAC will deny it.
 */
export function evaluateRsnatAuth(input: {
  utn?: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  runDate?: string | null;
}): RsnatAuthResult {
  const utn = String(input.utn ?? "").trim() || null;
  const periodStart = isIso(input.periodStart) ? input.periodStart : null;
  const periodEnd = isIso(input.periodEnd) ? input.periodEnd : null;
  const runDate = isIso(input.runDate) ? input.runDate : null;
  const daysToExpiry = periodEnd && runDate ? daysBetween(runDate, periodEnd) : null;

  const base = { utn, periodStart, periodEnd, daysToExpiry };

  if (!utn) {
    return {
      ...base,
      status: "missing",
      message:
        "No RSNAT prior-authorization UTN on file. Medicare requires prior authorization for repetitive scheduled non-emergent transport — submit the request to the MAC and record the UTN on the patient chart.",
    };
  }
  if (runDate && periodEnd && runDate > periodEnd) {
    return {
      ...base,
      status: "expired",
      message: `RSNAT authorization ${utn} expired ${periodEnd}, before the date of service ${runDate}. Obtain a new UTN for the current period.`,
    };
  }
  if (runDate && periodStart && runDate < periodStart) {
    return {
      ...base,
      status: "not_yet_effective",
      message: `RSNAT authorization ${utn} does not start until ${periodStart}, after the date of service ${runDate}. This trip is not covered by the authorization on file.`,
    };
  }
  return {
    ...base,
    status: "ok",
    message: periodEnd
      ? `RSNAT authorization ${utn} valid through ${periodEnd}.`
      : `RSNAT authorization ${utn} on file.`,
  };
}


/** Pure cap check. usedRoundTrips is the caller's period count; the optional
 * countingThisTrip flag does not alter it or add a second count.
 */
export function evaluateRsnatTripCap(input: {
  authorizedRoundTrips?: number | null;
  usedRoundTrips: number;
  countingThisTrip?: boolean;
}): {
  status: "ok" | "approaching" | "exceeded";
  authorized: number;
  used: number;
  remaining: number;
  message: string;
} {
  const authorized = input.authorizedRoundTrips ?? 40;
  const used = input.usedRoundTrips;
  // countingThisTrip: `used` already includes the trip being billed, so it is
  // over the cap only when used > authorized (trip #authorized is still covered).
  const over = input.countingThisTrip ? used > authorized : used >= authorized;
  const remaining = authorized - used;
  const status = over ? "exceeded"
    : remaining <= 4 && remaining > 0 ? "approaching" : "ok";
  const message = status === "exceeded"
    ? `RSNAT authorization covers ${authorized} round trips; ${used} already used. Request a new/added authorization from the MAC before billing.`
    : `${remaining} round trips left on RSNAT authorization.`;
  return { status, authorized, used, remaining, message };
}

/** Pure RSNAT history check against the CMS rule: ≥3 round trips within a
 * 10-day period, OR ≥1 round trip per week for 3 consecutive weeks.
 * Proxy: each DISTINCT service date counts as one round-trip day.
 * asOf (YYYY-MM-DD) optionally ignores dates after it.
 */
export function evaluateRsnatHistoryEligibility(
  serviceDates: string[],
  asOf?: string,
): { eligible: boolean; rule: "three_in_ten" | "weekly_for_three" | null; detail: string } {
  const DAY = 86_400_000;
  const days = [...new Set(serviceDates.map((d) => String(d).slice(0, 10)))]
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && (!asOf || d <= asOf))
    .map((d) => Math.floor(Date.parse(`${d}T00:00:00Z`) / DAY))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);
  // three_in_ten: dates i and i+2 within an inclusive 10-day window.
  for (let i = 0; i + 2 < days.length; i++) {
    if (days[i + 2] - days[i] <= 9) {
      return { eligible: true, rule: "three_in_ten", detail: "3 round trips within 10 days" };
    }
  }
  // weekly_for_three: 3 consecutive week indices (year-boundary safe).
  const weeks = [...new Set(days.map((n) => Math.floor(n / 7)))].sort((a, b) => a - b);
  let run = weeks.length ? 1 : 0;
  for (let i = 1; i < weeks.length; i++) {
    run = weeks[i] === weeks[i - 1] + 1 ? run + 1 : 1;
    if (run >= 3) {
      return { eligible: true, rule: "weekly_for_three", detail: "weekly round trips for 3+ consecutive weeks" };
    }
  }
  return { eligible: false, rule: null, detail: "Trip history does not meet RSNAT frequency criteria" };
}

/** True when a Medicare transport meets the RSNAT (Repetitive Scheduled
 *  Non-emergent) criteria that require prior authorization per CMS:
 *  Medicare payer AND (destination is a dialysis facility OR scheduled
 *  standing order OR recurring ≥3 times per week). The Medicare gate is
 *  required — non-Medicare standing orders never fire RSNAT. */
/** Original-Medicare claim (not name matching, so Medicare Advantage plans
 *  with their own member IDs are not held to the MBI format). */
function isMedicarePayer(claim: ReadinessInputs["claim"]): boolean {
  const t = String(claim.payer_type ?? "").toLowerCase().trim();
  const c = String((claim as any).payer_class ?? "").toLowerCase().trim();
  return t === "medicare" || c === "medicare";
}

/**
 * Transport kinds that are scheduled, non-emergency ambulance services and
 * therefore need a physician certification statement. 42 CFR 410.40(e)(1)
 * (repetitive scheduled — e.g. dialysis, wound care, recurring outpatient)
 * and (e)(2) (non-repetitive scheduled — e.g. IFT). Discharge and psych
 * moves are excluded: they are unscheduled or follow separate authorization.
 */
export const PCS_REQUIRED_TRANSPORT_KINDS = new Set(["dialysis", "ift", "wound_care", "outpatient"]);
const EMERGENCY_HCPCS = new Set(["A0427", "A0429"]);

/** True when the PCS rule applies by transport type, independent of the
 *  "PCS on file" toggle. Medicare (42 CFR 410.40) and Medicaid only;
 *  emergency transports never need a PCS. */
export function isPcsRequiredByTransport(claim: ReadinessInputs["claim"]): boolean {
  const kind = normalizeTransportKind(String((claim as any).transport_kind ?? (claim as any).trip_type ?? ""));
  if (!kind || !PCS_REQUIRED_TRANSPORT_KINDS.has(kind)) return false;
  if ((claim as any).has_emergency_event === true) return false;
  if ((claim.hcpcs_codes ?? []).some((c) => EMERGENCY_HCPCS.has(String(c).trim().toUpperCase()))) return false;
  const t = String(claim.payer_type ?? "").toLowerCase().trim();
  const c = String((claim as any).payer_class ?? "").toLowerCase().trim();
  return t === "medicare" || t === "medicaid" || c === "medicare" || c === "medicaid";
}

export function isRsnatTransport(
  claim: ReadinessInputs["claim"],
  patient?: ReadinessInputs["patient"],
  transport?: ReadinessInputs["transport"],
): boolean {
  const payerType = String(claim.payer_type ?? "").toLowerCase();
  const payerName = String(claim.payer_name ?? "").toLowerCase();
  const isMedicare = payerType === "medicare" || payerName.includes("medicare");
  if (!isMedicare) return false;

  const destFacType =
    String(
      transport?.destination_facility_type ??
        claim.destination_facility_meta?.facility_type ??
        "",
    ).toLowerCase();
  const isDialysisDest = destFacType === "dialysis";

  const standingOrder =
    transport?.standing_order === true || patient?.standing_order === true;

  const recurrence =
    transport?.recurrence_days ?? patient?.recurrence_days ?? [];
  const recurringHeavy = Array.isArray(recurrence) && recurrence.length >= 3;

  return isDialysisDest || standingOrder || recurringHeavy;
}

function splitName(name: string): { last: string; first: string } {
  const trimmed = (name || "").trim();
  if (!trimmed) return { last: "UNKNOWN", first: "UNKNOWN" };
  if (trimmed.includes(",")) {
    const [last, first] = trimmed.split(",").map((s) => s.trim());
    return { last: last || "UNKNOWN", first: first || "UNKNOWN" };
  }
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return { last: parts[0], first: "UNKNOWN" };
  return { last: parts[parts.length - 1], first: parts.slice(0, -1).join(" ") };
}

export function evaluateClaimReadiness(inputs: ReadinessInputs): ReadinessIssue[] {
  const { claim, billingState } = inputs;
  const issues: ReadinessIssue[] = [];
  // Patients page lives at /patients (no :id segment). We pass the id as a
  // query param so the page can auto-open the editor for the right record.
  const patientPath = claim.patient_id ? `/patients?patientId=${claim.patient_id}` : "/patients";
  // PCR fix links open in admin "QA / biller-fix" mode so the biller stays
  // inside the admin layout instead of being dropped into the Crew UI.
  const tripPath = claim.trip_id ? `/pcr?tripId=${claim.trip_id}&mode=qa-fix` : null;
  const claimPath = claim.id ? `/billing?claimId=${claim.id}` : "/billing";

  // Build a patient fix URL that merges the patientId param with a focus key.
  const patientFix = (focus: string) =>
    claim.patient_id
      ? `/patients?patientId=${claim.patient_id}&focus=${focus}`
      : `/patients?focus=${focus}`;

  const push = (i: Omit<ReadinessIssue, "stage"> & { stage?: ReadinessStage }) =>
    issues.push({ stage: "export", ...i });

  // Member ID
  const mid = String(claim.member_id ?? "").trim();
  if (!mid || mid.toUpperCase() === "UNKNOWN") {
    push({
      field: "member_id", severity: "block",
      message: "Missing member ID",
      fixPath: patientFix("member_id"),
      fixLabel: "Fix in patient chart",
    });
  }
  else if (isMedicarePayer(claim) && !isValidMbi(mid)) {
    // CMS MBI format (11 characters); a malformed MBI is rejected by the MAC.
    push({
      field: "member_id", severity: "block",
      message: "Medicare member ID is not a valid 11-character MBI",
      fixPath: patientFix("member_id"),
      fixLabel: "Fix in patient chart",
    });
  }

  // Service date
  if (!claim.run_date) {
    push({ field: "run_date", severity: "block", message: "Missing service date" });
  }

  // Total charge
  if (!claim.total_charge || claim.total_charge <= 0) {
    push({
      field: "total_charge", severity: "block",
      message: "Invalid charge amount",
      fixPath: `${claimPath}&focus=charges`,
      fixLabel: "Fix in claim",
    });
  }

  // HCPCS
  if (!claim.hcpcs_codes?.length) {
    push({
      field: "hcpcs_codes", severity: "block",
      message: "Missing HCPCS codes",
      fixPath: `${claimPath}&focus=hcpcs`,
      fixLabel: "Fix in claim",
    });
  }

  // Payer info — directory-backed. Upstream (queue layer) calls
  // resolvePayerForClaim() and forwards the result. A claim with no payer
  // identifiers at all is still a basic-data block; a claim whose payer is
  // not in the directory is a payer-mapping block. Either way we never let a
  // claim reach the generator without a real OA payer ID.
  if (!claim.payer_name && !claim.payer_id) {
    push({
      field: "payer_name", severity: "block",
      message: "Missing payer information",
      fixPath: patientFix("primary_payer"),
      fixLabel: "Fix in patient chart",
    });
  } else if (inputs.payerResolution && inputs.payerResolution.ok === false) {
    const r = inputs.payerResolution;
    push({
      field: "payer_name", severity: "block",
      message: r.detail || describePayerBlock(r.reason, { payerName: claim.payer_name, payerType: claim.payer_type }),
      fixPath: payerBlockIsChartFix(r.reason) ? patientFix("primary_payer") : PAYER_DIRECTORY_PATH,
      fixLabel: payerBlockIsChartFix(r.reason) ? "Fix in patient chart" : "Open payer directory",
    });
  }

  // ICD-10
  const allDiag = [...(claim.icd10_codes || []), ...(claim.diagnosis_codes || [])].filter(Boolean);
  if (allDiag.length === 0) {
    push({
      field: "icd10_codes", severity: "block",
      message: "ICD-10 code required, enter code from PCR",
      fixPath: tripPath ? `${tripPath}&focus=icd10` : patientFix("icd10"),
      fixLabel: tripPath ? "Fix in PCR" : "Fix in patient chart",
    });
  }

  // Patient name
  const { last, first } = splitName(claim.patient_name || "");
  if (!claim.patient_name?.trim() || last === "UNKNOWN" || first === "UNKNOWN") {
    push({
      field: "patient_name", severity: "block",
      message: "Missing patient first or last name",
      fixPath: patientFix("name"),
      fixLabel: "Fix in patient chart",
    });
  }

  // DOB
  const dob = (claim.patient_dob || "").trim();
  if (!dob || dob === "1900-01-01" || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) {
    push({
      field: "patient_dob", severity: "block",
      message: "Missing patient date of birth",
      fixPath: patientFix("dob"),
      fixLabel: "Fix in patient chart",
    });
  }

  // Sex
  const sex = (claim.patient_sex || "").toUpperCase();
  if (sex !== "M" && sex !== "F" && sex !== "MALE" && sex !== "FEMALE") {
    push({
      field: "patient_sex", severity: "block",
      message: "Missing patient sex",
      fixPath: patientFix("sex"),
      fixLabel: "Fix in patient chart",
    });
  }

  // Address
  const parsed = parseAddressString(claim.patient_address ?? claim.patient_pickup_address ?? "");
  const street = (claim.patient_address ?? "").trim() || parsed.street;
  const city = (claim.patient_city ?? "").trim() || parsed.city;
  const zip = (claim.patient_zip ?? "").trim() || parsed.zip;
  if (!street.trim() || !city.trim() || !zip.trim()) {
    push({
      field: "patient_address", severity: "block",
      message: "Patient address incomplete, update patient record before submitting.",
      fixPath: patientFix("address"),
      fixLabel: "Fix in patient chart",
    });
  }

  // Timely filing
  if (claim.run_date && /^\d{4}-\d{2}-\d{2}$/.test(claim.run_date)) {
    const limit = timelyFilingDays(claim.payer_type, billingState ?? null);
    const dos = new Date(claim.run_date + "T00:00:00");
    const deadline = new Date(dos.getTime() + limit * 24 * 60 * 60 * 1000);
    if (Date.now() > deadline.getTime()) {
      const daysOver = Math.floor((Date.now() - deadline.getTime()) / (1000 * 60 * 60 * 24));
      push({
        field: "timely_filing", severity: "block",
        message: `Timely filing deadline passed. DOS ${claim.run_date} is ${daysOver} days past the ${limit}-day limit for ${claim.payer_type ?? "payer"}.`,
      });
    }
  }

  // Origin/Destination type
  if (!claim.origin_type || !String(claim.origin_type).trim()) {
    push({
      field: "origin_type", severity: "block",
      message: "Missing origin type, required for ambulance origin/destination modifier.",
      fixPath: tripPath ? `${tripPath}&focus=origin_type` : undefined,
      fixLabel: tripPath ? "Fix in PCR" : undefined,
    });
  }
  if (!claim.destination_type || !String(claim.destination_type).trim()) {
    push({
      field: "destination_type", severity: "block",
      message: "Missing destination type, required for ambulance origin/destination modifier.",
      fixPath: tripPath ? `${tripPath}&focus=destination_type` : undefined,
      fixLabel: tripPath ? "Fix in PCR" : undefined,
    });
  }

  // Pickup ZIP
  const pickupZip = (claim.origin_zip ?? "").trim();
  if (!pickupZip || !/^\d{5}(?:-?\d{4})?$/.test(pickupZip)) {
    // Routing: recurring patient run → patient chart owns the pickup address.
    // One-off run (no patient_id, or scheduling leg is_oneoff) → PCR/trip edit.
    const isOneoff = !!claim.is_oneoff || !claim.patient_id;
    const zipFixPath = isOneoff
      ? (tripPath ? `${tripPath}&focus=origin_zip` : undefined)
      : patientFix("address");
    const zipFixLabel = isOneoff
      ? (tripPath ? "Fix in PCR" : undefined)
      : "Fix in patient chart";
    push({
      field: "origin_zip", severity: "block",
      message: "Missing or invalid pickup ZIP, required for Loop 2310E (Medicare GPCI lookup).",
      fixPath: zipFixPath,
      fixLabel: zipFixLabel,
    });
  }

  // Pickup / drop-off address completeness (X12 005010X222A1 Loops 2310E /
  // 2310F: N3 street + N4 city, state, ZIP). Uses the exact values the 837P
  // would print, so the gate and the file cannot disagree.
  if (inputs.checkTransportAddresses) {
    for (const end of ["origin", "destination"] as const) {
      const parts = ambulanceLocationParts(claim as ClaimForEDI, end);
      if (parts.complete) continue;
      // The pickup ZIP rule above already reports a pickup missing only its ZIP.
      if (end === "origin" && parts.missing.length === 1 && parts.missing[0] === "ZIP") continue;
      const label = end === "origin" ? "Pickup" : "Drop-off";
      const type = String((end === "origin" ? claim.origin_type : claim.destination_type) ?? "").toLowerCase();
      const isResidence = type.includes("resid");
      const facName = String((end === "origin" ? claim.pickup_facility_name : claim.dropoff_facility_name) ?? "").trim();
      const isOneoff = !!claim.is_oneoff || !claim.patient_id;
      const missing = parts.missing.join(", ");
      if (isResidence) {
        push({
          field: `${end}_address`, severity: "block",
          message: `${label} address is incomplete (missing ${missing}). Enter the full street, city, state and ZIP for the patient's residence.`,
          fixPath: isOneoff ? (tripPath ? `${tripPath}&focus=${end}_address` : undefined) : patientFix("address"),
          fixLabel: isOneoff ? (tripPath ? "Fix in PCR" : undefined) : "Fix in patient chart",
        });
      } else {
        push({
          field: `${end}_address`, severity: "block",
          message: facName
            ? `${label} address is incomplete (missing ${missing}). Add the full street, city, state and ZIP to the facility "${facName}".`
            : `${label} address is incomplete (missing ${missing}). Add this location to Facilities with its full street, city, state and ZIP, using the same name as on the trip.`,
          // Facility names are business names (not patient data), so the link
          // can open Facilities already filtered to the one that needs fixing.
          fixPath: facName ? `/facilities?q=${encodeURIComponent(facName)}` : "/facilities",
          fixLabel: facName ? "Open facility" : "Open Facilities",
        });
      }
    }
  }

  // ---- Biller-stage pre-submission checks (additive) ----------------------

  // Rule 5 — PCS certification required when PCS is on file (or the patient
  // chart asserts one). Emergency transports never assert pcs_on_file, so
  // they are untouched by this rule.
  //
  // Two separate failures are enforced:
  //   5a. No certification date at all.
  //   5b. The certification is outside the 42 CFR 410.40(d) 60-day window
  //       for this date of service (or post-dates the transport). Before
  //       this, an expired PCS was only a soft warning in the pre-submit
  //       checklist — the queue path let it through to the payer.
  const pcsAsserted = claim.pcs_on_file === true || inputs.patient?.pcs_on_file === true;
  // 42 CFR 410.40(e): scheduled non-emergency transport needs a PCS whether
  // or not the toggle was ticked, so the rule is also keyed to transport type.
  if (pcsAsserted || isPcsRequiredByTransport(claim)) {
    const pcsFixPath = claim.id ? `/billing?claimId=${claim.id}&focus=pcs` : "/billing?focus=pcs";
    const certDate = String(claim.pcs_certification_date ?? "").trim();
    const chartSigned = String(inputs.patient?.pcs_signed_date ?? "").trim();
    if (!certDate && !chartSigned) {
      issues.push({
        field: "pcs_certification_date",
        severity: "block",
        stage: "biller",
        message: pcsAsserted
          ? "PCS certification date missing"
          : "PCS required for scheduled non-emergency transport (42 CFR 410.40), none on file",
        fixPath: pcsFixPath,
        fixLabel: "Open PCS panel",
      });
    } else {
      const win = evaluatePcsWindow({
        patientSignedDate: inputs.patient?.pcs_signed_date,
        billerCertificationDate: claim.pcs_certification_date,
        patientExpirationDate: inputs.patient?.pcs_expiration_date,
        runDate: claim.run_date,
      });
      if (win.status === "expired" || win.status === "signed_after_dos") {
        issues.push({
          field: "pcs_certification_date",
          severity: "block",
          stage: "biller",
          message: win.message,
          fixPath: pcsFixPath,
          fixLabel: "Open PCS panel",
        });
      }
    }

    // 5c. The PCS must be the actual signed document, not a flag plus typed
    //     fields. New claims block; older and simulated claims are flagged.
    if (inputs.pcsDocument) {
      const doc = evaluatePcsDocument({
        uploadDates: inputs.pcsDocument.uploadDates,
        referenceSignedDate: certDate || chartSigned || null,
        claimCreatedAt: claim.created_at,
        isSimulated: claim.is_simulated,
      });
      if (doc.severity) {
        issues.push({
          field: PCS_DOCUMENT_FIELD,
          severity: doc.severity,
          stage: "biller",
          message: doc.message,
          fixPath: pcsFixPath,
          fixLabel: "Open PCS panel",
        });
      }
    }
  }


  // Rule 4 — Stretcher claims need a secondary diagnosis supporting
  // bed-confinement. If stretcher_placement is set and not "ambulatory",
  // require at least 2 ICD-10 codes.
  const stretcher = String(claim.stretcher_placement ?? "").trim().toLowerCase();
  if (stretcher && stretcher !== "ambulatory" && stretcher !== "none") {
    const codes = [
      ...(claim.icd10_codes || []),
      ...(claim.diagnosis_codes || []),
    ].filter((c) => String(c ?? "").trim().length > 0);
    // De-dupe so a single code repeated across both arrays doesn't pass.
    const unique = Array.from(new Set(codes.map((c) => String(c).trim().toUpperCase())));
    if (unique.length < 2) {
      issues.push({
        field: "icd10_codes",
        severity: "block",
        stage: "biller",
        message: "Stretcher claim needs a secondary diagnosis supporting bed-confinement",
        fixPath: claim.trip_id ? `/pcr?tripId=${claim.trip_id}&mode=qa-fix&focus=icd10` : undefined,
        fixLabel: claim.trip_id ? "Fix in PCR" : undefined,
      });
    }
  }

  // Rule 2 — RSNAT prior authorization required for Medicare repetitive
  // non-emergent transport (dialysis destination, standing order, or
  // ≥3x/week recurrence). The UTN must exist AND the date of service must
  // fall inside the authorized period — an auth that ended before the run,
  // or that does not start until after it, covers nothing.
  if (isRsnatTransport(claim, inputs.patient, inputs.transport)) {
    const auth = evaluateRsnatAuth({
      utn: inputs.patient?.prior_auth_utn,
      periodStart: inputs.patient?.prior_auth_period_start,
      periodEnd: inputs.patient?.prior_auth_period_end,
      runDate: claim.run_date,
    });
    if (auth.status !== "ok") {
      issues.push({
        field: "prior_auth_utn",
        severity: "block",
        stage: "biller",
        message: `Prior authorization (RSNAT) required for repetitive Medicare transport. ${auth.message}`,
        fixPath: claim.patient_id
          ? `/patients?patientId=${claim.patient_id}&focus=prior_auth`
          : "/patients?focus=prior_auth",
        fixLabel: "Fix in patient chart",
      });
    } else if (auth.daysToExpiry !== null && auth.daysToExpiry <= 14) {
      issues.push({
        field: "prior_auth_utn",
        severity: "warn",
        stage: "biller",
        message: `RSNAT authorization ${auth.utn} expires ${auth.periodEnd} (${auth.daysToExpiry} days after this date of service). Request the next authorization now so upcoming trips aren't blocked.`,
        fixPath: claim.patient_id
          ? `/patients?patientId=${claim.patient_id}&focus=prior_auth`
          : "/patients?focus=prior_auth",
        fixLabel: "Open patient chart",
      });
    }
  }


  // Rule 1 (backstop) — A leg whose type or facility says "dialysis" must
  // resolve to J (freestanding) or G (hospital-based) via the canonical
  // ambulance-modifier resolver. If the resolver yields "D" for a side
  // flagged as dialysis (subtype unknown / facility unmatched), block the
  // claim before EDI generation so a wrong modifier can't reach a payer.
  const sideIsDialysis = (
    type?: string | null,
    meta?: { facility_type?: string | null } | null | undefined,
  ): boolean => {
    if (meta?.facility_type && String(meta.facility_type).toLowerCase() === "dialysis") return true;
    const t = String(type ?? "").trim().toLowerCase();
    return !!t && t.includes("dialysis");
  };
  const resolveSide = (
    type?: string | null,
    meta?: { facility_type?: string | null; dialysis_subtype?: string | null } | null | undefined,
  ): string | null => {
    try { return locationTypeCode(type ?? null, meta ?? null); } catch { return null; }
  };
  const dialysisFixPath = claim.trip_id
    ? `/pcr?tripId=${claim.trip_id}&mode=qa-fix&focus=facility`
    : (claim.id ? `/billing?claimId=${claim.id}&focus=facility` : undefined);
  // Dialysis with no known hospital-based/freestanding status bills as
  // freestanding J by default. Never a block — ask the biller to confirm.
  for (const [field, type, meta] of [
    ["origin_type", claim.origin_type, claim.origin_facility_meta],
    ["destination_type", claim.destination_type, claim.destination_facility_meta],
  ] as const) {
    if (dialysisSubtypeUnconfirmed(type, meta)) {
      issues.push({
        field,
        severity: "warn",
        stage: "biller",
        message:
          "Dialysis site billed as freestanding (J) because the facility's hospital-based/freestanding status isn't on file — confirm J vs G.",
        fixPath: "/facilities",
        fixLabel: "Open facilities",
      });
    }
  }
  if (sideIsDialysis(claim.origin_type, claim.origin_facility_meta)) {
    if (resolveSide(claim.origin_type, claim.origin_facility_meta) === "D") {
      issues.push({
        field: "origin_type",
        severity: "block",
        stage: "biller",
        message:
          "Dialysis leg didn't resolve to a dialysis modifier (J/G) — set or confirm the facility for this trip.",
        fixPath: dialysisFixPath,
        fixLabel: dialysisFixPath ? "Fix in trip" : undefined,
      });
    }
  }
  if (sideIsDialysis(claim.destination_type, claim.destination_facility_meta)) {
    if (resolveSide(claim.destination_type, claim.destination_facility_meta) === "D") {
      issues.push({
        field: "destination_type",
        severity: "block",
        stage: "biller",
        message:
          "Dialysis leg didn't resolve to a dialysis modifier (J/G) — set or confirm the facility for this trip.",
        fixPath: dialysisFixPath,
        fixLabel: dialysisFixPath ? "Fix in trip" : undefined,
      });
    }
  }

  // Rule 3a — Hospice + Medicare. A hospice-enrolled patient's transport
  // related to the terminal illness bills to hospice, not Medicare Part B.
  // Operator can clear this block by confirming the trip is UNRELATED to
  // the terminal illness (hospice_unrelated_to_terminal=true on the claim).
  {
    const hospice = inputs.patient?.hospice_enrolled === true;
    const payerType3 = String(claim.payer_type ?? "").toLowerCase();
    const payerName3 = String(claim.payer_name ?? "").toLowerCase();
    const isMedicare3 = payerType3 === "medicare" || payerName3.includes("medicare");
    const confirmedUnrelated = claim.hospice_unrelated_to_terminal === true;
    if (hospice && isMedicare3 && !confirmedUnrelated) {
      issues.push({
        field: "hospice_unrelated_to_terminal",
        severity: "block",
        stage: "biller",
        message:
          "Hospice-enrolled patient — terminal-illness transport bills to hospice, not Medicare Part B. If this trip is unrelated to the terminal illness, confirm to proceed.",
        fixPath: claim.patient_id
          ? `/patients?patientId=${claim.patient_id}&focus=hospice`
          : "/patients?focus=hospice",
        fixLabel: "Open hospice section",
      });
    }
  }

  // Rule 3b — Z51.5 (palliative care) alone doesn't support medical
  // necessity. Require at least one non-Z51 ICD-10.
  {
    const allDx = [
      ...(claim.icd10_codes || []),
      ...(claim.diagnosis_codes || []),
    ]
      .map((c) => String(c ?? "").trim().toUpperCase())
      .filter((c) => c.length > 0);
    const hasZ515 = allDx.some((c) => c === "Z51.5" || c === "Z515");
    const hasNonZ51 = allDx.some((c) => !/^Z51(\.|$)/.test(c));
    if (hasZ515 && !hasNonZ51) {
      issues.push({
        field: "icd10_codes",
        severity: "block",
        stage: "biller",
        message:
          "Z51.5 (palliative care) alone doesn't support medical necessity — add the terminal-illness diagnosis.",
        fixPath: claim.trip_id ? `/pcr?tripId=${claim.trip_id}&mode=qa-fix&focus=icd10` : undefined,
        fixLabel: claim.trip_id ? "Fix in PCR" : undefined,
      });
    }
  }

  // Rule 6 — PCS-vs-condition mismatch. Presence isn't truth: if the chart /
  // PCS says wheelchair but the run documents stretcher (or bed-confinement
  // disagrees), the claim can't go out.
  {
    const mismatches = evaluatePcsConsistency({
      chartMobility: inputs.patient?.mobility,
      chartBedConfined: inputs.patient?.default_bed_confined,
      documentedMobility: inputs.transport?.patient_mobility,
      stretcherRequired: inputs.transport?.stretcher_required,
      stretcherPlacement: claim.stretcher_placement,
      bedConfined: inputs.transport?.bed_confined,
    });
    for (const m of mismatches) {
      issues.push({
        field: m.code,
        severity: "block",
        stage: "biller",
        message: m.message,
        fixPath: claim.trip_id ? `/pcr?tripId=${claim.trip_id}&mode=qa-fix&focus=mobility` : undefined,
        fixLabel: claim.trip_id ? "Fix in PCR" : undefined,
      });
    }
  }

  return issues;
}

/** Convert structured issues back to flat strings for callers that haven't
 *  migrated yet (preserves existing validateClaimForEDI return-shape). */
export function readinessToErrorStrings(issues: ReadinessIssue[]): string[] {
  return issues.map((i) => i.message);
}
