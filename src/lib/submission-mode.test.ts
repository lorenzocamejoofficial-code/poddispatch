/**
 * Live-vs-test envelope parity gate.
 *
 * Company TYPE is the only thing that decides test vs live:
 *   real company (not sandbox, not creator-test) -> live file name
 *   sandbox / creator-test company               -> OATEST file name
 * ISA15 is "P" for EVERY file (Office Ally companion guide: "ISA15 Usage
 * Indicator P — Production File. For testing, send OATEST in the filename.").
 *
 * Nothing else may influence it — not per-claim `is_simulated`, not the batch
 * contents, not the global vendor `test_mode` row.
 */
import { describe, it, expect, vi } from "vitest";
import { isTestCompanyRow, usageIndicatorFor } from "@/lib/submission-mode";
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

const submitter = (company: Parameters<typeof usageIndicatorFor>[0]): SubmitterInfo => ({
  submitter_id: "SUB123",
  submitter_name: "TEST EMS LLC",
  contact_name: "Jane Doe",
  contact_phone: "4045551212",
  usage_indicator: usageIndicatorFor(company),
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
    const edi = generateEDI837P([fixtureClaim()], providerMap, submitter({ is_sandbox: false, creator_test_tenant: false }));
    expect(isa15(edi)).toBe("P");
  });

  it("sandbox and creator-test company files also carry ISA15=P; OATEST in the file name is the only test signal", () => {
    for (const company of [{ is_sandbox: true, creator_test_tenant: false }, { is_sandbox: false, creator_test_tenant: true }]) {
      const edi = generateEDI837P([fixtureClaim()], providerMap, submitter(company));
      expect(isa15(edi)).toBe("P");
      expect(usageIndicatorFor(company)).toBe("P");
      expect(generateEDIFilename(isTestCompanyRow(company))).toContain("OATEST");
    }
  });

  it("a test company's file differs from a live one only by file name, never by envelope", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-15T12:00:00"));
    vi.spyOn(Math, "random").mockReturnValue(0.123456789);
    const test = generateEDI837P([fixtureClaim()], providerMap, submitter({ is_sandbox: true }));
    const live = generateEDI837P([fixtureClaim()], providerMap, submitter({ is_sandbox: false }));
    vi.useRealTimers();
    vi.restoreAllMocks();
    expect(test).toBe(live);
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
    expect(src).toContain("usage_indicator: usageIndicatorFor(company");
    expect(src).not.toMatch(/usage_indicator:[^\n]*"T"/);
    expect(src).toContain("isTestCompanyRow(company");
    expect(src).not.toMatch(/row\.test_mode/);
  });

  it("the submit path decides the envelope with isTestCompanyRow", () => {
    const src = read("./queue-claims-for-submission.ts");
    expect(src).toContain("isTestCompanyRow(company)");
    expect(src).toContain("usage_indicator: usageIndicatorFor(company)");
    expect(src).not.toMatch(/usage_indicator:[^\n]*"T"/);
    expect(src).not.toMatch(/vendor[^\n]*test_mode\s*===/);
  });

  it("test companies get the OATEST file name, real companies do not", () => {
    expect(generateEDIFilename(isTestCompanyRow({ is_sandbox: true }))).toContain("OATEST");
    expect(generateEDIFilename(isTestCompanyRow({ creator_test_tenant: true }))).toContain("OATEST");
    expect(generateEDIFilename(isTestCompanyRow({ is_sandbox: false, creator_test_tenant: false }))).not.toContain("OATEST");
  });
});
