/**
 * Signed-PCS document backing (pure).
 *
 * Medicare requires the supplier to HOLD the signed Physician Certification
 * Statement and produce it on audit (42 CFR 410.40); it is not sent on the
 * claim. A "PCS on file" flag with typed fields is not that document, so a
 * claim that relies on a PCS must have an uploaded PCS document
 * (`document_attachments.document_type = 'pcs'`) on the patient or the trip.
 *
 * Going forward that is a hard block. Claims created before the rule existed,
 * and simulated/test claims, are flagged for review instead of blocked.
 */

/** Claims created on or after this date must have the signed document. */
export const PCS_DOCUMENT_REQUIRED_FROM = "2026-12-16";

export const PCS_DOCUMENT_FIELD = "pcs_document";

/** record id (patient or trip) → upload dates (YYYY-MM-DD) of its PCS documents. */
export type PcsDocumentIndex = Map<string, string[]>;

export type PcsDocumentStatus = "attached" | "missing" | "stale" | "unverified";

export interface PcsDocumentCheckInput {
  /** Upload dates of PCS documents on this claim's patient or trip. null = the lookup failed. */
  uploadDates: string[] | null;
  /** The PCS signature date this claim relies on (claim certification date, else chart). */
  referenceSignedDate?: string | null;
  /** claim_records.created_at */
  claimCreatedAt?: string | null;
  isSimulated?: boolean | null;
}

export interface PcsDocumentCheck {
  status: PcsDocumentStatus;
  /** null when a current document is attached. */
  severity: "block" | "warn" | null;
  message: string;
}

const day = (v: unknown): string => String(v ?? "").slice(0, 10);

/** True when the claim predates the rule or is simulated: flag, never block. */
export function isPcsDocumentLegacy(input: Pick<PcsDocumentCheckInput, "claimCreatedAt" | "isSimulated">): boolean {
  if (input.isSimulated === true) return true;
  const created = day(input.claimCreatedAt);
  return /^\d{4}-\d{2}-\d{2}$/.test(created) && created < PCS_DOCUMENT_REQUIRED_FROM;
}

export function evaluatePcsDocument(input: PcsDocumentCheckInput): PcsDocumentCheck {
  const legacy = isPcsDocumentLegacy(input);
  const severity = legacy ? "warn" : "block";

  if (input.uploadDates === null) {
    return {
      status: "unverified",
      severity,
      message: "Could not check for the signed PCS document. Refresh and try again.",
    };
  }
  const dates = input.uploadDates.map(day).filter(Boolean);
  if (!dates.length) {
    return {
      status: "missing",
      severity,
      message: legacy
        ? "PCS document missing: review. No signed PCS is attached for this claim; attach it before an audit asks for it."
        : "PCS document missing: attach the signed PCS. Medicare requires the signed form on file (42 CFR 410.40), not just the typed details.",
    };
  }
  const signed = day(input.referenceSignedDate);
  // A renewed PCS needs its own upload: a document uploaded before the
  // signature date it is meant to prove cannot be that document.
  if (/^\d{4}-\d{2}-\d{2}$/.test(signed) && !dates.some((d) => d >= signed)) {
    return {
      status: "stale",
      severity,
      message: `PCS document out of date: the attached document was uploaded before the PCS signature date ${signed}. Attach the renewed signed PCS.`,
    };
  }
  return { status: "attached", severity: null, message: "Signed PCS document attached." };
}

/** Upload dates for one claim from the loaded index; null when the index failed to load. */
export function pcsDocumentDatesFor(
  index: PcsDocumentIndex | null,
  patientId?: string | null,
  tripId?: string | null,
): string[] | null {
  if (!index) return null;
  return [patientId, tripId].filter(Boolean).flatMap((id) => index.get(id as string) ?? []);
}
