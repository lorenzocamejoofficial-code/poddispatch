import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import * as core from "./payer-catalog-core";
import * as edgeCore from "../../supabase/functions/_shared/payer-catalog-core";
import { toPayerResolution } from "./payer-directory-lookup";
import { CLAIM_FILING_INDICATORS, describePayerBlock, payerAttentionSummary, payerBlockIsChartFix } from "./payer-directory-rules";
import { normalizePayerClass } from "./payer-class";
import { generateEDI837P } from "./edi-837p-generator";
import { completeClaims, goldenProvider, goldenSubmitter } from "./__fixtures__/complete-claims-837p";

const read = (rel: string) => readFileSync(path.resolve(__dirname, "../..", rel), "utf8");
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// Synthetic catalog: made-up payers and IDs, never real ones.
const catalog: core.CatalogPayerRow[] = [
  { id: "p-mcr", payer_name: "Sample Medicare Part B", payer_class: "medicare", oa_payer_id: "SYN01", claim_filing_indicator: "MB", is_class_default: true, enrollment_required: true, aliases: ["Sample MAC"] },
  { id: "p-mcd", payer_name: "Sample Medicaid", payer_class: "medicaid", oa_payer_id: "SYN02", claim_filing_indicator: "MC", is_class_default: true, enrollment_required: true },
  { id: "p-cmo", payer_name: "Sample Managed Care", payer_class: "medicaid", oa_payer_id: "SYN03", claim_filing_indicator: "MC", filing_indicator_needs_confirmation: true },
  { id: "p-com1", payer_name: "Sample Commercial One", payer_class: "commercial", oa_payer_id: "SYN04", claim_filing_indicator: "CI" },
  { id: "p-com2", payer_name: "Sample Commercial Two", payer_class: "commercial", oa_payer_id: "SYN05", claim_filing_indicator: "CI" },
  { id: "p-off", payer_name: "Sample Retired Plan", payer_class: "commercial", oa_payer_id: "SYN06", claim_filing_indicator: "CI", is_active: false },
  { id: "p-noind", payer_name: "Sample Listed Only", payer_class: null, oa_payer_id: "SYN07", claim_filing_indicator: null },
];

describe("shared payer catalog: lookup order", () => {
  it("1. the plan saved on the claim wins over the name and the class default", () => {
    const r = core.resolvePayerFromCatalog(catalog, { catalog_payer_id: "p-cmo", payer_name: "medicaid", payer_type: "medicaid" });
    expect(r).toMatchObject({ ok: true, match_strategy: "catalog_payer" });
    expect(r.ok && r.row.oa_payer_id).toBe("SYN03");
  });

  it("2. exact name match is case-insensitive and also checks other names", () => {
    expect(core.resolvePayerFromCatalog(catalog, { payer_name: "  sample commercial two ", payer_type: "commercial" }))
      .toMatchObject({ ok: true, match_strategy: "payer_name", row: { id: "p-com2" } });
    expect(core.resolvePayerFromCatalog(catalog, { payer_name: "SAMPLE MAC", payer_type: "medicare" }))
      .toMatchObject({ ok: true, match_strategy: "payer_name", row: { id: "p-mcr" } });
  });

  it("3. a blank or class-word name falls back to the standard payer for the class", () => {
    for (const payer_name of ["", null, "medicare", "MEDICARE"]) {
      expect(core.resolvePayerFromCatalog(catalog, { payer_name, payer_type: "medicare" }))
        .toMatchObject({ ok: true, match_strategy: "class_default", row: { id: "p-mcr" } });
    }
    expect(core.resolvePayerFromCatalog(catalog, { payer_name: "MEDICAID", payer_type: "medicaid" }))
      .toMatchObject({ ok: true, row: { id: "p-mcd" } });
  });

  it("a new company with no setup of its own bills Medicare and Medicaid", () => {
    // Nothing company-specific goes into the lookup at all.
    for (const [type, id] of [["medicare", "SYN01"], ["medicaid", "SYN02"]] as const) {
      const res = toPayerResolution(catalog, { company_id: "brand-new-company", payer_name: type, payer_type: type });
      expect(res).toMatchObject({ ok: true, oa_payer_id: id });
    }
    expect(read("src/lib/payer-directory-lookup.ts")).not.toMatch(/\.eq\("company_id"/);
  });

  it("4. a specific payer that is not listed is held, never billed to the class default", () => {
    expect(core.resolvePayerFromCatalog(catalog, { payer_name: "Sample Medicare Advantage", payer_type: "medicare" }))
      .toMatchObject({ ok: false, reason: "no_directory_match" });
  });

  it("a class with no standard payer asks for the plan on the patient chart", () => {
    expect(core.resolvePayerFromCatalog(catalog, { payer_name: "private", payer_type: "commercial" }))
      .toMatchObject({ ok: false, reason: "plan_required", payer_class: "commercial" });
    expect(core.resolvePayerFromCatalog([], { payer_name: "", payer_type: "medicare" }))
      .toMatchObject({ ok: false, reason: "plan_required" });
  });

  it("inactive and incomplete payers are never billed", () => {
    expect(core.resolvePayerFromCatalog(catalog, { catalog_payer_id: "p-off", payer_name: "Sample Retired Plan", payer_type: "commercial" }))
      .toMatchObject({ ok: false, reason: "no_directory_match" });
    expect(core.resolvePayerFromCatalog(catalog, { payer_name: "Sample Listed Only" }))
      .toMatchObject({ ok: false, reason: "missing_claim_filing_indicator" });
    expect(core.isCatalogPayerBillable(catalog[6])).toBe(false);
    expect(core.catalogPayerMissing({ oa_payer_id: " ", claim_filing_indicator: "mb" })).toEqual(["Office Ally payer ID", "claim filing indicator"]);
  });

  it("two listed payers with the same name are ambiguous unless the class tells them apart", () => {
    const twins: core.CatalogPayerRow[] = [
      { id: "a", payer_name: "Sample Twin", payer_class: "commercial", oa_payer_id: "SYN10", claim_filing_indicator: "CI" },
      { id: "b", payer_name: "Sample Twin", payer_class: "medicaid", oa_payer_id: "SYN11", claim_filing_indicator: "MC" },
    ];
    expect(core.resolvePayerFromCatalog(twins, { payer_name: "Sample Twin" })).toMatchObject({ ok: false, reason: "ambiguous_payer_type" });
    expect(core.resolvePayerFromCatalog(twins, { payer_name: "Sample Twin", payer_type: "medicaid" })).toMatchObject({ ok: true, row: { id: "b" } });
  });

  it("no payer at all is reported as missing", () => {
    expect(core.resolvePayerFromCatalog(catalog, {})).toMatchObject({ ok: false, reason: "missing_inputs" });
  });

  it("the class reader agrees with the app's payer-class rule", () => {
    const spellings = ["medicare", "Medicaid", "private", "Private Insurance", "commercial", "facility", "facility-contract",
      "cash", "self pay", "self_pay", "Georgia Medicaid", "Medicare Part B", "patient", "", "unknown plan", null];
    for (const v of spellings) expect(core.catalogClassOf(v)).toBe(normalizePayerClass(v));
  });

  it("the filing codes are the same list the forms offer", () => {
    expect([...core.CATALOG_FILING_CODES]).toEqual(CLAIM_FILING_INDICATORS.map((c) => c.code));
  });
});

describe("enrollment stays per company and is only a warning", () => {
  it("warns only for an enrollment-required payer without confirmed claim enrollment", () => {
    expect(core.needsEnrollmentWarning(catalog[0], [])).toBe(true);
    expect(core.needsEnrollmentWarning(catalog[0], [{ catalog_payer_id: "p-mcr", edi_enrolled: false }])).toBe(true);
    expect(core.needsEnrollmentWarning(catalog[0], [{ catalog_payer_id: "p-mcr", edi_enrolled: true }])).toBe(false);
    // Another payer's enrollment does not count.
    expect(core.needsEnrollmentWarning(catalog[0], [{ catalog_payer_id: "p-mcd", edi_enrolled: true }])).toBe(true);
    // Not required: never warns.
    expect(core.needsEnrollmentWarning(catalog[2], [])).toBe(false);
  });

  it("an unenrolled company still resolves the payer (no hold)", () => {
    expect(toPayerResolution(catalog, { payer_type: "medicare", payer_name: "medicare" }))
      .toMatchObject({ ok: true, enrollment_required: true });
  });

  it("the billing notice lists only what the company must act on", () => {
    const claims = [
      { payer_name: "medicare", payer_type: "medicare" },
      { payer_name: "private", payer_type: "commercial" },
      { payer_name: "Sample Unlisted Plan", payer_type: "commercial" },
      { catalog_payer_id: "p-com1", payer_name: "Sample Commercial One", payer_type: "commercial" },
    ];
    const s = payerAttentionSummary(claims, catalog, []);
    expect(s.status).toBe("attention");
    expect(s.planNeeded).toBe(1);
    expect(s.enrollmentPending).toEqual(["Sample Medicare Part B"]);
    expect(s.notSetUp).toEqual(["Sample Unlisted Plan"]);
    expect(s.body).not.toMatch(/payer ID|filing indicator/i);

    const quiet = payerAttentionSummary([claims[0], claims[3]], catalog, [{ catalog_payer_id: "p-mcr", edi_enrolled: true }]);
    expect(quiet.status).toBe("ready");
  });
});

describe("hold wording is tenant-safe and never asks a customer for a payer ID", () => {
  const reasons = ["no_directory_match", "plan_required", "lookup_failed", "directory_row_missing_oa_payer_id",
    "missing_claim_filing_indicator", "ambiguous_payer_type", "missing_inputs"] as const;

  it("no ids, table names, reason codes or payer-ID requests", () => {
    for (const r of reasons) {
      const msg = describePayerBlock(r, { payerName: "", payerType: "medicare", directoryName: "Sample Payer" });
      expect(msg).not.toMatch(UUID);
      expect(msg).not.toMatch(/payer_catalog|payer_directory|oa_payer_id|claim_filing_indicator|company=|no_directory_match|plan_required/);
      expect(msg).not.toMatch(/Office Ally payer ID|filing indicator|your payer directory/i);
    }
  });

  it("says what to do", () => {
    expect(describePayerBlock("plan_required", { payerType: "commercial" })).toMatch(/Choose this patient's Commercial insurance plan on the patient chart/);
    expect(describePayerBlock("no_directory_match", { payerName: "Sample Unlisted Plan" })).toMatch(/^Sample Unlisted Plan isn't set up for electronic billing yet\. Contact PodDispatch support/);
    expect(payerBlockIsChartFix("plan_required")).toBe(true);
    expect(payerBlockIsChartFix("no_directory_match")).toBe(false);
  });

  it("the resolution detail carries that wording", () => {
    const r = toPayerResolution(catalog, { payer_name: "private", payer_type: "commercial" });
    expect(r).toMatchObject({ ok: false, reason: "plan_required" });
    expect((r as any).detail).toMatch(/Commercial insurance plan/);
  });
});

describe("already-complete claims are byte-identical through the catalog", () => {
  it("resolving the golden claims' payer from the catalog reproduces the golden file exactly", () => {
    const golden = read("src/lib/__fixtures__/complete-claims-837p.golden.txt");
    // A catalog row holding the same values the company's own row used to hold.
    const goldenClaims = completeClaims();
    const rows: core.CatalogPayerRow[] = [...new Map(goldenClaims.map((c) => [
      `${c.payer_id}|${c.claim_filing_indicator}`,
      { id: `cat-${c.payer_id}`, payer_name: c.payer_name, payer_class: core.catalogClassOf(c.payer_type), oa_payer_id: c.payer_id,
        claim_filing_indicator: c.claim_filing_indicator, is_class_default: true },
    ])).values()];
    const viaCatalog = goldenClaims.map((c) => {
      const r = toPayerResolution(rows, { company_id: "any-company", payer_name: c.payer_name, payer_type: c.payer_type });
      if (r.ok !== true) throw new Error(`golden claim did not resolve: ${r.reason}`);
      return { ...c, payer_id: r.oa_payer_id, payer_name: r.payer_name, claim_filing_indicator: r.claim_filing_indicator };
    });
    // Same frozen clock and control numbers the golden file was captured with.
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-15T12:00:00"));
    vi.spyOn(Math, "random").mockReturnValue(0.123456789);
    expect(generateEDI837P(viaCatalog, new Map([["co-1", goldenProvider]]), goldenSubmitter)).toBe(golden);
  });
});

describe("the server copy cannot drift", () => {
  it("both copies decide every case identically", () => {
    const inputs: core.CatalogLookupInput[] = [
      { catalog_payer_id: "p-cmo" }, { payer_name: "medicare", payer_type: "medicare" }, { payer_name: "private", payer_type: "commercial" },
      { payer_name: "Sample Commercial Two" }, { payer_name: "Sample Unlisted Plan", payer_type: "commercial" }, {},
      { payer_name: "Sample Listed Only" }, { catalog_payer_id: "p-off", payer_type: "commercial" },
    ];
    for (const i of inputs) expect(edgeCore.resolvePayerFromCatalog(catalog, i)).toEqual(core.resolvePayerFromCatalog(catalog, i));
  });

  it("the Simulation Lab runner uses the shared rule and no per-company payer table", () => {
    const runner = read("supabase/functions/oatest-run/index.ts");
    expect(runner).toContain('from "../_shared/payer-catalog-core.ts"');
    expect(runner).toContain("resolvePayerFromCatalog(rows, input)");
    expect(runner).not.toMatch(/from\("payer_directory"\)/);
  });

  it("no export path reads a per-company payer ID any more", () => {
    for (const f of ["src/pages/EDIExport.tsx", "src/lib/queue-claims-for-submission.ts", "src/lib/claim-review-pdf.ts", "src/lib/payer-directory-lookup.ts"]) {
      expect(read(f)).not.toMatch(/from\("payer_directory"\)/);
    }
  });
});
