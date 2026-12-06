/**
 * Pre-dispatch document sufficiency (pure, no I/O).
 *
 * Answers "are this patient's documents complete enough to dispatch and bill
 * consistently?" BEFORE the run rolls. Separate from completed-claim
 * readiness (claim-readiness.ts) — do not merge.
 *
 * Only objective, already-adopted rules are built in:
 *  - PCS present / signed / signer credentialed / sections complete, dated
 *    no more than 60 days before the run date (42 CFR 410.40(e)).
 *  - RSNAT cap: MAC default 40 round trips per authorization window.
 *  - RSNAT grace: round trips allowed before an affirmed UTN is expected
 *    (owner-stated default 3; configurable).
 * Everything else ("complete enough to be affirmed") comes from the
 * company's biller-configured checklist. With no checklist the result says
 * so — it never substitutes medical judgment.
 */

export type DocLevel = "ok" | "flag" | "block";

export interface DocIssue {
  code: string;
  level: Exclude<DocLevel, "ok">;
  message: string;
}

export interface PcsDocState {
  present: boolean;
  signed?: boolean | null;
  signerCredentialed?: boolean | null;
  sectionsComplete?: boolean | null;
  /** YYYY-MM-DD */
  certificationDate?: string | null;
}

export interface PriorAuthState {
  status: "none" | "submitted" | "pending" | "affirmed" | "non_affirmed" | "expired";
  hasUtn: boolean;
  /** YYYY-MM-DD inclusive */
  windowStart?: string | null;
  windowEnd?: string | null;
  authorizedRoundTrips?: number | null;
}

export interface ChecklistItemState {
  id: string;
  label: string;
  /** Biller decides whether a missing item flags or blocks. */
  severity: "flag" | "block";
  satisfied: boolean;
}

export interface DispatchDocInput {
  /** YYYY-MM-DD */
  runDate: string;
  pcsRequired: boolean;
  pcs: PcsDocState | null;
  rsnatApplies: boolean;
  priorAuth?: PriorAuthState | null;
  /** Furnished round trips already used (excl. cancelled/no-show), counting this one. */
  roundTripsUsedIncludingThis?: number;
  /** null/undefined = company has not configured a checklist yet. */
  checklist?: ChecklistItemState[] | null;
  graceRoundTrips?: number;
}

export interface DispatchDocResult {
  level: DocLevel;
  issues: DocIssue[];
  checklistConfigured: boolean;
}

export const PCS_MAX_AGE_DAYS = 60;
export const RSNAT_DEFAULT_CAP = 40;
export const RSNAT_DEFAULT_GRACE_ROUND_TRIPS = 3;

function dayDiff(fromIso: string, toIso: string): number | null {
  const a = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  if (isNaN(a) || isNaN(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

export function evaluateDispatchDocuments(input: DispatchDocInput): DispatchDocResult {
  const issues: DocIssue[] = [];

  if (input.pcsRequired) {
    const p = input.pcs;
    if (!p || !p.present) {
      issues.push({ code: "pcs_missing", level: "block", message: "PCS is required for this transport and none is on file." });
    } else {
      if (p.signed === false) issues.push({ code: "pcs_unsigned", level: "block", message: "PCS is not signed." });
      if (p.signerCredentialed === false) issues.push({ code: "pcs_signer_not_credentialed", level: "block", message: "PCS signer is not a credentialed certifier." });
      if (p.sectionsComplete === false) issues.push({ code: "pcs_incomplete", level: "block", message: "PCS has incomplete sections." });
      if (!p.certificationDate) {
        issues.push({ code: "pcs_undated", level: "block", message: "PCS has no certification date." });
      } else {
        const age = dayDiff(p.certificationDate, input.runDate);
        if (age === null) issues.push({ code: "pcs_undated", level: "block", message: "PCS certification date is unreadable." });
        else if (age < 0) issues.push({ code: "pcs_future_dated", level: "flag", message: "PCS is dated after the run date." });
        else if (age > PCS_MAX_AGE_DAYS) issues.push({ code: "pcs_expired", level: "block", message: `PCS is ${age} days old at the run date (limit ${PCS_MAX_AGE_DAYS}).` });
      }
    }
  }

  if (input.rsnatApplies) {
    const pa = input.priorAuth ?? { status: "none", hasUtn: false };
    const used = input.roundTripsUsedIncludingThis ?? 0;
    const grace = input.graceRoundTrips ?? RSNAT_DEFAULT_GRACE_ROUND_TRIPS;
    const affirmed = pa.status === "affirmed" && pa.hasUtn;
    const inWindow =
      affirmed && (!pa.windowStart || (dayDiff(pa.windowStart, input.runDate) ?? -1) >= 0) &&
      (!pa.windowEnd || (dayDiff(input.runDate, pa.windowEnd) ?? -1) >= 0);

    if (affirmed && !inWindow) {
      issues.push({ code: "pa_expired", level: "block", message: "Run date is outside the affirmed prior-authorization window. Request re-authorization." });
    } else if (affirmed) {
      const cap = pa.authorizedRoundTrips ?? RSNAT_DEFAULT_CAP;
      if (used > cap) issues.push({ code: "pa_cap_exceeded", level: "block", message: `Round trip ${used} exceeds the ${cap} authorized.` });
    } else if (pa.status === "non_affirmed") {
      issues.push({ code: "pa_non_affirmed", level: "block", message: "Prior authorization was non-affirmed." });
    } else if (used > grace) {
      issues.push({ code: "pa_missing_past_grace", level: "flag", message: `Round trip ${used} with no affirmed UTN (first ${grace} allowed).` });
    }
  }

  const configured = Array.isArray(input.checklist);
  for (const item of input.checklist ?? []) {
    if (!item.satisfied) issues.push({ code: `checklist:${item.id}`, level: item.severity, message: `Missing: ${item.label}` });
  }

  const level: DocLevel = issues.some((i) => i.level === "block") ? "block" : issues.length ? "flag" : "ok";
  return { level, issues, checklistConfigured: configured };
}
