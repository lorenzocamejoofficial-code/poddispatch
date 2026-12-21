// GENERATED FILE — DO NOT EDIT.
// Source of truth: src/lib/payer-catalog-core.ts — regenerate with scripts/sync-billing-to-edge.sh
/**
 * payer-catalog-core — the ONE payer lookup rule for 837P files.
 *
 * PodDispatch is the single Office Ally submitter for every company, so the
 * payer -> Office Ally payer ID -> claim filing indicator mapping is one
 * central, creator-owned catalog shared by all companies. No company ever
 * enters a payer ID or a filing indicator.
 *
 * Dependency-free on purpose: scripts/sync-billing-to-edge.sh copies this file
 * into supabase/functions/_shared so the Simulation Lab OATEST runner resolves
 * payers exactly like the download and submit paths. Keep it import-free.
 *
 * Lookup order:
 *   1. the catalog payer saved on the claim (plan chosen on the patient chart)
 *   2. exact, case-insensitive match of the claim's payer name against catalog
 *      names and "also known as" names
 *   3. the catalog default for the claim's payer class
 *   4. otherwise the claim is held; nothing is ever guessed.
 */

/** X12 005010X222A1 SBR09 codes the 837P generator accepts. */
export const CATALOG_FILING_CODES: ReadonlyArray<string> = [
  "MB", "MA", "MC", "CI", "16", "BL", "HM", "WC", "AM", "CH", "VA", "ZZ",
];

export interface CatalogPayerRow {
  id: string;
  payer_name: string;
  payer_class?: string | null;
  oa_payer_id?: string | null;
  claim_filing_indicator?: string | null;
  filing_indicator_needs_confirmation?: boolean | null;
  is_class_default?: boolean | null;
  aliases?: string[] | null;
  enrollment_required?: boolean | null;
  is_active?: boolean | null;
}

export interface CatalogLookupInput {
  catalog_payer_id?: string | null;
  payer_name?: string | null;
  payer_type?: string | null;
}

export type CatalogMatchStrategy = "catalog_payer" | "payer_name" | "class_default";

export type CatalogFailReason =
  | "no_directory_match"
  | "plan_required"
  | "directory_row_missing_oa_payer_id"
  | "missing_claim_filing_indicator"
  | "ambiguous_payer_type"
  | "missing_inputs";

export type CatalogLookupResult =
  | { ok: true; row: CatalogPayerRow; match_strategy: CatalogMatchStrategy }
  | { ok: false; reason: CatalogFailReason; row?: CatalogPayerRow; payer_class: string | null };

const CLASS_ALIASES: Record<string, string> = {
  medicare: "medicare",
  medicaid: "medicaid",
  self_pay: "self_pay",
  selfpay: "self_pay",
  self: "self_pay",
  cash: "self_pay",
  cash_payment: "self_pay",
  private_pay: "self_pay",
  patient: "self_pay",
  commercial: "commercial",
  private: "commercial",
  insurance: "commercial",
  private_insurance: "commercial",
  facility: "facility",
  facility_contract: "facility",
  contract: "facility",
};

/** Payer class of a free-text payer value. Mirrors normalizePayerClass in
 *  payer-class.ts (a test compares the two); unknown values return null. */
export function catalogClassOf(value: string | null | undefined): string | null {
  const raw = String(value ?? "").toLowerCase().trim().replace(/[\s-]+/g, "_");
  if (!raw) return null;
  if (CLASS_ALIASES[raw]) return CLASS_ALIASES[raw];
  if (raw.includes("medicaid")) return "medicaid";
  if (raw.includes("medicare")) return "medicare";
  if (raw.includes("self") || raw.includes("cash") || raw.includes("patient") || raw.includes("private_pay") || raw === "privatepay") return "self_pay";
  return null;
}

/** True for a blank value or a bare class word ("medicare", "Medicaid",
 *  "private insurance"): the only names allowed to fall back to the class
 *  default. "Sample Medicare Advantage" is a specific payer, not a class word. */
export function isBareClassWord(value: string | null | undefined): boolean {
  const raw = String(value ?? "").toLowerCase().trim().replace(/[\s-]+/g, "_");
  return !raw || !!CLASS_ALIASES[raw];
}

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();

/** What a catalog payer still needs before a claim can be billed to it. */
export function catalogPayerMissing(row: Pick<CatalogPayerRow, "oa_payer_id" | "claim_filing_indicator"> | null | undefined): string[] {
  const missing: string[] = [];
  if (!String(row?.oa_payer_id ?? "").trim()) missing.push("Office Ally payer ID");
  if (!CATALOG_FILING_CODES.includes(String(row?.claim_filing_indicator ?? ""))) missing.push("claim filing indicator");
  return missing;
}

export function isCatalogPayerBillable(row: CatalogPayerRow | null | undefined): boolean {
  return !!row && row.is_active !== false && catalogPayerMissing(row).length === 0;
}

function finish(row: CatalogPayerRow, strategy: CatalogMatchStrategy): CatalogLookupResult {
  const payer_class = row.payer_class ?? null;
  if (!String(row.oa_payer_id ?? "").trim()) return { ok: false, reason: "directory_row_missing_oa_payer_id", row, payer_class };
  if (!CATALOG_FILING_CODES.includes(String(row.claim_filing_indicator ?? ""))) {
    return { ok: false, reason: "missing_claim_filing_indicator", row, payer_class };
  }
  return { ok: true, row, match_strategy: strategy };
}

/** Resolve a claim's payer against the shared catalog. Pure: no I/O. */
export function resolvePayerFromCatalog(
  rows: ReadonlyArray<CatalogPayerRow>,
  input: CatalogLookupInput,
): CatalogLookupResult {
  const active = rows.filter((r) => r && r.is_active !== false);
  const savedId = String(input.catalog_payer_id ?? "").trim();
  const name = norm(input.payer_name);
  const bareName = isBareClassWord(input.payer_name);
  const payerClass = catalogClassOf(input.payer_type) ?? catalogClassOf(input.payer_name);

  if (!savedId && !name && !String(input.payer_type ?? "").trim()) {
    return { ok: false, reason: "missing_inputs", payer_class: null };
  }

  // 1. The plan saved on the claim.
  if (savedId) {
    const row = active.find((r) => r.id === savedId);
    if (row) return finish(row, "catalog_payer");
  }

  // 2. Exact name or "also known as" match.
  if (name) {
    let matches = active.filter(
      (r) => norm(r.payer_name) === name || (r.aliases ?? []).some((a) => norm(a) === name),
    );
    if (matches.length > 1 && payerClass) {
      const sameClass = matches.filter((r) => r.payer_class === payerClass);
      if (sameClass.length > 0) matches = sameClass;
    }
    if (matches.length > 1) {
      const billable = matches.filter((r) => isCatalogPayerBillable(r));
      if (billable.length === 1) matches = billable;
    }
    if (matches.length === 1) return finish(matches[0], "payer_name");
    if (matches.length > 1) return { ok: false, reason: "ambiguous_payer_type", payer_class: payerClass };
  }

  // 3. The default payer for the class (for example Medicare Part B).
  if (payerClass) {
    const def = active.find((r) => r.is_class_default === true && r.payer_class === payerClass);
    // A specific payer name that is not in the catalog must never be billed
    // to the class default: only a blank or class-word name falls through.
    if (def && bareName) return finish(def, "class_default");
  }

  // 4. Held.
  if (!bareName) return { ok: false, reason: "no_directory_match", payer_class: payerClass };
  if (payerClass) return { ok: false, reason: "plan_required", payer_class: payerClass };
  return { ok: false, reason: "no_directory_match", payer_class: null };
}

export interface EnrollmentFlags { catalog_payer_id?: string | null; edi_enrolled?: boolean | null }

/** True when Office Ally requires enrollment for this payer and the company's
 *  claim (EDI) enrollment is not confirmed. Advisory only: never a block. */
export function needsEnrollmentWarning(
  row: Pick<CatalogPayerRow, "id" | "enrollment_required"> | null | undefined,
  enrollments: ReadonlyArray<EnrollmentFlags>,
): boolean {
  if (!row || row.enrollment_required !== true) return false;
  return !enrollments.some((e) => e.catalog_payer_id === row.id && e.edi_enrolled === true);
}
