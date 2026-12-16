/**
 * Payer directory rules shared by the directory form, the lookup and every
 * claim gate.
 *
 * - CLAIM_FILING_INDICATORS: the X12 005010X222A1 SBR09 codes the 837P
 *   generator and the payer_directory CHECK constraint accept. Labels are the
 *   TR3 code definitions. No payer IDs live here: Office Ally payer IDs vary
 *   by payer/contractor and must be entered by the biller from the Office
 *   Ally payer list — never pre-filled or guessed.
 * - isPayerReadyToBill: an entry can be billed only with BOTH an Office Ally
 *   payer ID and a filing indicator.
 * - describePayerBlock: human-readable, actionable block text. Never includes
 *   company ids, table names or any patient data.
 */

/** Where the Payer Directory tab actually lives. */
export const PAYER_DIRECTORY_PATH = "/billing?tab=payer-directory";

export const CLAIM_FILING_INDICATORS: ReadonlyArray<{ code: string; label: string }> = [
  { code: "MB", label: "Medicare Part B" },
  { code: "MA", label: "Medicare Part A" },
  { code: "MC", label: "Medicaid" },
  { code: "CI", label: "Commercial Insurance Co." },
  { code: "16", label: "Health Maintenance Organization (HMO) Medicare Risk" },
  { code: "BL", label: "Blue Cross/Blue Shield" },
  { code: "HM", label: "Health Maintenance Organization" },
  { code: "WC", label: "Workers' Compensation Health Claim" },
  { code: "AM", label: "Automobile Medical" },
  { code: "CH", label: "Champus (TRICARE)" },
  { code: "VA", label: "Veterans Affairs Plan" },
  { code: "ZZ", label: "Mutually Defined (needs biller review)" },
];

const FILING_CODES = new Set(CLAIM_FILING_INDICATORS.map((c) => c.code));

export function isValidFilingIndicator(value: unknown): boolean {
  return typeof value === "string" && FILING_CODES.has(value);
}

export interface PayerReadinessRow {
  oa_payer_id?: string | null;
  claim_filing_indicator?: string | null;
}

/** What a directory entry still needs before a claim can be billed to it. */
export function payerMissingFields(row: PayerReadinessRow | null | undefined): string[] {
  const missing: string[] = [];
  if (!(row?.oa_payer_id ?? "").trim()) missing.push("Office Ally payer ID");
  if (!isValidFilingIndicator(row?.claim_filing_indicator)) missing.push("claim filing indicator");
  return missing;
}

export function isPayerReadyToBill(row: PayerReadinessRow | null | undefined): boolean {
  return payerMissingFields(row).length === 0;
}

const TYPE_LABELS: Record<string, string> = {
  medicare: "Medicare",
  medicaid: "Medicaid",
  commercial: "Commercial",
  facility: "Facility",
  other: "Other",
};

/** A display name for the payer a claim is trying to bill. Prefers the payer
 *  name; falls back to the payer type ("medicare" → "Medicare"). */
export function payerDisplayLabel(payerName?: string | null, payerType?: string | null): string {
  const name = (payerName ?? "").trim();
  const type = (payerType ?? "").trim().toLowerCase();
  // A bare class word typed as the name reads better capitalized.
  if (name) return TYPE_LABELS[name.toLowerCase()] ?? name;
  if (type) return TYPE_LABELS[type] ?? type.charAt(0).toUpperCase() + type.slice(1);
  return "this payer";
}

export type PayerBlockReason =
  | "no_directory_match"
  | "directory_row_missing_oa_payer_id"
  | "missing_claim_filing_indicator"
  | "ambiguous_payer_type"
  | "missing_inputs";

/** Human-readable block text for a failed payer lookup. */
export function describePayerBlock(
  reason: PayerBlockReason,
  ctx: { payerName?: string | null; payerType?: string | null; directoryName?: string | null } = {},
): string {
  const claimPayer = payerDisplayLabel(ctx.payerName, ctx.payerType);
  const entry = (ctx.directoryName ?? "").trim() || claimPayer;
  switch (reason) {
    case "no_directory_match":
      return `Add ${claimPayer} to your payer directory (with its Office Ally payer ID and claim filing indicator) before billing this claim.`;
    case "directory_row_missing_oa_payer_id":
      return `The payer directory entry "${entry}" is missing its Office Ally payer ID. Add it before billing this claim.`;
    case "missing_claim_filing_indicator":
      return `The payer directory entry "${entry}" is missing its claim filing indicator. Add it before billing this claim.`;
    case "ambiguous_payer_type":
      return `Your payer directory has more than one ${claimPayer} payer. Choose the specific payer on the patient chart so this claim goes to the right one.`;
    case "missing_inputs":
    default:
      return "This claim has no payer. Set the primary payer on the patient chart.";
  }
}

export interface PayerSetupSummary {
  status: "empty" | "incomplete" | "ready";
  title: string;
  body: string;
}

/** Setup guidance for a company's whole directory (drives PayerSetupNotice). */
export function payerSetupSummary(
  rows: Array<PayerReadinessRow & { payer_name?: string | null }>,
): PayerSetupSummary {
  if (rows.length === 0) {
    return {
      status: "empty",
      title: "Set up your payers before your first claim",
      body: "Add each payer you bill (for example Medicare or Medicaid) with its Office Ally payer ID and claim filing indicator. Claims cannot be exported or submitted until their payer is set up.",
    };
  }
  const notReady = rows.filter((r) => !isPayerReadyToBill(r));
  if (notReady.length > 0) {
    const names = notReady.map((r) => (r.payer_name ?? "").trim() || "Unnamed payer");
    const shown = names.slice(0, 3).join(", ") + (names.length > 3 ? ` and ${names.length - 3} more` : "");
    return {
      status: "incomplete",
      title: `${notReady.length} payer${notReady.length === 1 ? "" : "s"} not ready to bill`,
      body: `${shown}: add the Office Ally payer ID and claim filing indicator. Claims to these payers are held until both are filled in.`,
    };
  }
  return { status: "ready", title: "", body: "" };
}
