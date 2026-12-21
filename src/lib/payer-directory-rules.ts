/**
 * Payer rules shared by the creator Payer Catalog, the customer Payer
 * Directory tab, the lookup and every claim gate.
 *
 * - The payer -> Office Ally payer ID -> filing indicator mapping is central
 *   (payer_catalog, creator-owned). Customers never enter either value; the
 *   matching rule itself lives in the import-free payer-catalog-core.ts.
 * - CLAIM_FILING_INDICATORS: the X12 005010X222A1 SBR09 codes the 837P
 *   generator and the catalog CHECK constraint accept, with TR3 labels.
 * - describePayerBlock: human-readable, actionable block text. Never asks a
 *   customer for a payer ID, and never includes company ids, table names or
 *   patient data.
 */
import {
  resolvePayerFromCatalog, needsEnrollmentWarning,
  type CatalogPayerRow, type EnrollmentFlags,
} from "./payer-catalog-core";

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
  | "plan_required"
  | "lookup_failed"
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
  const classLabel = TYPE_LABELS[(ctx.payerType ?? "").trim().toLowerCase()] ?? "";
  switch (reason) {
    case "no_directory_match":
      return `${claimPayer} isn't set up for electronic billing yet. Contact PodDispatch support to have it added.`;
    case "plan_required":
      return `Choose this patient's ${classLabel ? `${classLabel} ` : ""}insurance plan on the patient chart. If the plan isn't listed, contact PodDispatch support.`;
    case "directory_row_missing_oa_payer_id":
    case "missing_claim_filing_indicator":
      return `${entry} isn't ready for electronic billing yet. Contact PodDispatch support.`;
    case "ambiguous_payer_type":
      return `More than one payer matches ${claimPayer}. Choose the specific insurance plan on the patient chart so this claim goes to the right one.`;
    case "lookup_failed":
      return "The payer list could not be loaded. Reload the page and try again.";
    case "missing_inputs":
    default:
      return "This claim has no payer. Set the primary payer on the patient chart.";
  }
}

/** True when the fix for a payer hold is on the patient chart (not support). */
export function payerBlockIsChartFix(reason: PayerBlockReason): boolean {
  return reason === "plan_required" || reason === "ambiguous_payer_type" || reason === "missing_inputs";
}

export interface PayerAttention {
  status: "ready" | "attention";
  /** Unsent claims whose patient still needs a specific plan chosen. */
  planNeeded: number;
  /** Unsent claims whose payer is not in the shared list yet. */
  notSetUp: string[];
  /** Enrollment-required payers this company bills without confirmed enrollment. */
  enrollmentPending: string[];
  title: string;
  body: string;
}

/**
 * What a company's billing team actually has to act on. Nothing here asks
 * the customer for a payer ID: the shared payer list is PodDispatch's job.
 */
export function payerAttentionSummary(
  claims: ReadonlyArray<{ catalog_payer_id?: string | null; payer_name?: string | null; payer_type?: string | null }>,
  catalog: ReadonlyArray<CatalogPayerRow>,
  enrollments: ReadonlyArray<EnrollmentFlags>,
): PayerAttention {
  let planNeeded = 0;
  const notSetUp = new Set<string>();
  const enrollmentPending = new Set<string>();
  for (const c of claims) {
    const r = resolvePayerFromCatalog(catalog, c);
    if (r.ok === true) {
      if (needsEnrollmentWarning(r.row, enrollments)) enrollmentPending.add(r.row.payer_name);
    } else if (r.reason === "plan_required" || r.reason === "ambiguous_payer_type") {
      planNeeded += 1;
    } else if (r.reason !== "missing_inputs") {
      notSetUp.add(r.row?.payer_name ?? payerDisplayLabel(c.payer_name, c.payer_type));
    }
  }
  const parts: string[] = [];
  if (planNeeded > 0) {
    parts.push(`${planNeeded} claim${planNeeded === 1 ? "" : "s"} need${planNeeded === 1 ? "s" : ""} the patient's insurance plan chosen on the patient chart.`);
  }
  if (enrollmentPending.size > 0) {
    parts.push(`Enrollment is not confirmed yet for ${[...enrollmentPending].join(", ")}. Claims can still be sent but may be rejected until enrollment is approved.`);
  }
  if (notSetUp.size > 0) {
    parts.push(`${[...notSetUp].join(", ")} ${notSetUp.size === 1 ? "is" : "are"} not set up for electronic billing yet. Contact PodDispatch support.`);
  }
  return {
    status: parts.length === 0 ? "ready" : "attention",
    planNeeded,
    notSetUp: [...notSetUp],
    enrollmentPending: [...enrollmentPending],
    title: parts.length === 0 ? "" : "Payer items need attention",
    body: parts.join(" "),
  };
}
