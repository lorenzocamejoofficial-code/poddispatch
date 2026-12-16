/**
 * Live-vs-test envelope parity gate.
 *
 * Company TYPE is the only thing that decides the ISA15 usage indicator:
 *   real company (not sandbox, not creator-test) -> ISA15 = P (live)
 *   sandbox / creator-test company               -> ISA15 = T (OATEST)
 *
 * Nothing else may influence it — not per-claim `is_simulated`, not the batch
 * contents, not the global vendor `test_mode` row.
 */
import { describe, it, expect } from "vitest";
import { isTestCompanyRow } from "@/lib/submission-mode";
import { generateEDI837P, generateEDIFilename, type ProviderInfo, type SubmitterInfo } from "@/lib/edi-837p-generator";
import { fixtureClaim } from "@/lib/claim-parity.test";

const provider: ProviderInfo = {
  npi: "1234567893",
  tax_id: "123456789",
  organization_name: "TEST EMS LLC",
  address: "100 Main St",
  city: "Atlanta",
  state: "GA",
  zip: "30301",
  phone: "4045551212",
};

const submitter = (isTest: boolean): SubmitterInfo => ({
  submitter_id: "SUB123",
  submitter_name: "TEST EMS LLC",
  contact_name: "Jane Doe",
  contact_phone: "4045551212",
  usage_indicator: isTest ? "T" : "P",
});

const isa15 = (edi: string): string => {
  const isa = edi.split("~")[0];
  return isa.split("*")[15];
};

describe("company type decides live vs test", () => {
  it("real company is live", () => {
    expect(isTestCompanyRow({ is_sandbox: false, creator_test_tenant: false })).toBe(false);
  });

  it("sandbox company is test", () => {
    expect(isTestCompanyRow({ is_sandbox: true, creator_test_tenant: false })).toBe(true);
  });

  it("creator test tenant is test", () => {
    expect(isTestCompanyRow({ is_sandbox: false, creator_test_tenant: true })).toBe(true);
  });

  it("missing/unknown company defaults to live, never test", () => {
    expect(isTestCompanyRow(null)).toBe(false);
    expect(isTestCompanyRow({})).toBe(false);
  });
});

describe("ISA15 parity", () => {
  const providerMap = new Map([["co-1", provider]]);

  it("real company file carries ISA15=P", () => {
    const isTest = isTestCompanyRow({ is_sandbox: false, creator_test_tenant: false });
    const edi = generateEDI837P([fixtureClaim()], providerMap, submitter(isTest));
    expect(isa15(edi)).toBe("P");
  });

  it("sandbox company file carries ISA15=T", () => {
    const isTest = isTestCompanyRow({ is_sandbox: true, creator_test_tenant: false });
    const edi = generateEDI837P([fixtureClaim()], providerMap, submitter(isTest));
    expect(isa15(edi)).toBe("T");
  });
});


describe("download and submit share the company-type rule", () => {
  // Source guard: neither path may read the vendor test_mode value to choose
  // the envelope. (Office Ally routes test files by the OATEST file name; the
  // company type decides both that name and ISA15.)
  const read = (rel: string) =>
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require("fs").readFileSync(require("path").resolve(__dirname, rel), "utf8") as string;

  it("the 837P download page decides the envelope with isTestCompanyRow", () => {
    const src = read("../pages/EDIExport.tsx");
    expect(src).toContain('usage_indicator: isTestCompany ? "T" : "P"');
    expect(src).toContain("isTestCompanyRow(company");
    expect(src).not.toMatch(/row\.test_mode/);
  });

  it("the submit path decides the envelope with isTestCompanyRow", () => {
    const src = read("./queue-claims-for-submission.ts");
    expect(src).toContain("isTestCompanyRow(company)");
    expect(src).toContain('usage_indicator: testMode ? "T" : "P"');
    expect(src).not.toMatch(/vendor[^\n]*test_mode\s*===/);
  });

  it("test companies get the OATEST file name, real companies do not", () => {
    expect(generateEDIFilename(isTestCompanyRow({ is_sandbox: true }))).toContain("OATEST");
    expect(generateEDIFilename(isTestCompanyRow({ creator_test_tenant: true }))).toContain("OATEST");
    expect(generateEDIFilename(isTestCompanyRow({ is_sandbox: false, creator_test_tenant: false }))).not.toContain("OATEST");
  });
});
