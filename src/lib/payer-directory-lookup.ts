/**
 * Payer lookup
 * ------------
 * Resolves a claim's payer to its Office Ally payer ID (837P Loop 2010BB
 * NM109, Loop 2330B for COB) and claim filing indicator (SBR09).
 *
 * The mapping is ONE central, creator-owned catalog (`payer_catalog`) shared
 * by every company: PodDispatch is the single Office Ally submitter, so no
 * company enters payer IDs. The matching rule is the pure, import-free
 * `resolvePayerFromCatalog` in payer-catalog-core.ts (also bundled into the
 * Simulation Lab runner); this module only loads the catalog.
 *
 * A failed lookup returns { ok: false, reason, detail }. Callers MUST treat
 * that as a hard block and never fall back to a payer-name string.
 */

import { supabase } from "@/integrations/supabase/client";
import { describePayerBlock, type PayerBlockReason } from "./payer-directory-rules";
import { resolvePayerFromCatalog, type CatalogPayerRow } from "./payer-catalog-core";

export type PayerResolution =
  | {
      ok: true;
      /** The catalog payer's id. */
      directory_id: string;
      oa_payer_id: string;
      payer_name: string;
      payer_type: string | null;
      /** X12 SBR09 claim filing indicator from the catalog. MUST be projected
       *  onto ClaimForEDI.claim_filing_indicator and
       *  ClaimCobInfo.claim_filing_indicator by every caller — the generator
       *  rejects emissions that don't carry it. */
      claim_filing_indicator: string;
      match_strategy: "catalog_payer" | "payer_name" | "class_default";
      /** Office Ally requires provider enrollment before claims to this payer. */
      enrollment_required: boolean;
      /** The filing indicator still needs a biller's confirmation. */
      filing_indicator_needs_confirmation: boolean;
    }
  | {
      ok: false;
      reason: PayerBlockReason;
      /** Human-readable, actionable text (see describePayerBlock). Safe to
       *  show to tenants: no company ids, table names or patient data. */
      detail?: string;
    };

export interface ResolveInput {
  /** Kept for callers; the catalog is shared, so it does not scope the lookup. */
  company_id?: string | null;
  /** The plan saved on the claim (chosen on the patient chart). */
  catalog_payer_id?: string | null;
  payer_name?: string | null;
  payer_type?: string | null;
}

export const CATALOG_COLUMNS =
  "id, payer_name, payer_class, oa_payer_id, claim_filing_indicator, filing_indicator_needs_confirmation, is_class_default, aliases, enrollment_required, is_active";

type CatalogLoad = { ok: boolean; rows: CatalogPayerRow[] };
let cache: { at: number; promise: Promise<CatalogLoad> } | null = null;
const CACHE_MS = 30_000;

async function fetchBillableCatalog(): Promise<CatalogLoad> {
  // Only payers that can be billed: active, with a filing indicator. The full
  // Office Ally list is far larger, so read in pages on a stable order.
  const rows: CatalogPayerRow[] = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await (supabase as any)
      .from("payer_catalog")
      .select(CATALOG_COLUMNS)
      .eq("is_active", true)
      .not("claim_filing_indicator", "is", null)
      .order("payer_name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) return { ok: false, rows: [] };
    rows.push(...((data as CatalogPayerRow[]) ?? []));
    if (!data || data.length < PAGE) break;
  }
  return { ok: true, rows };
}

/** The billable part of the shared payer catalog (cached briefly). */
export function loadBillablePayerCatalog(): Promise<CatalogLoad> {
  const now = Date.now();
  if (cache && now - cache.at < CACHE_MS) return cache.promise;
  const promise = fetchBillableCatalog().then(
    (r) => { if (!r.ok) cache = null; return r; },
    () => { cache = null; return { ok: false, rows: [] } as CatalogLoad; },
  );
  cache = { at: now, promise };
  return promise;
}

export function clearPayerCatalogCache(): void {
  cache = null;
}

/** Turn a pure catalog match into the resolution callers consume. */
export function toPayerResolution(rows: ReadonlyArray<CatalogPayerRow>, input: ResolveInput): PayerResolution {
  const r = resolvePayerFromCatalog(rows, input);
  if (r.ok === true) {
    return {
      ok: true,
      directory_id: r.row.id,
      oa_payer_id: String(r.row.oa_payer_id),
      payer_name: r.row.payer_name,
      payer_type: r.row.payer_class ?? null,
      claim_filing_indicator: String(r.row.claim_filing_indicator),
      match_strategy: r.match_strategy,
      enrollment_required: r.row.enrollment_required === true,
      filing_indicator_needs_confirmation: r.row.filing_indicator_needs_confirmation === true,
    };
  }
  return {
    ok: false,
    reason: r.reason,
    detail: describePayerBlock(r.reason, {
      payerName: input.payer_name,
      payerType: r.payer_class ?? input.payer_type,
      directoryName: r.row?.payer_name,
    }),
  };
}

/** Resolve a payer for a single claim. Read-only. */
export async function resolvePayerForClaim(input: ResolveInput): Promise<PayerResolution> {
  const loaded = await loadBillablePayerCatalog();
  if (!loaded.ok) {
    return { ok: false, reason: "lookup_failed", detail: describePayerBlock("lookup_failed") };
  }
  return toPayerResolution(loaded.rows, input);
}
