import { describe, it, expect } from "vitest";
import { toVendorSubmitterResult } from "./vendor-submitter";
import { validateSubmitterInfo, generateEDI837P } from "./edi-837p-generator";
import { fixtureClaim } from "./claim-parity.test";

const row = {
  submitter_id: "SYNTHSUB01", submitter_name: "SYNTHETIC VENDOR", contact_name: "Test Contact",
  contact_phone: "4045550100", receiver_id: "330897513", receiver_name: "OFFICE ALLY", test_mode: null,
};

describe("vendor submitter envelope lookup", () => {
  it("a configured vendor passes the submitter validation", () => {
    const r = toVendorSubmitterResult([row], null);
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(validateSubmitterInfo({ ...r.envelope, usage_indicator: "P" } as any)).toEqual([]);
  });

  it("no row means genuinely unconfigured", () => {
    expect(toVendorSubmitterResult([], null)).toEqual({ status: "unconfigured" });
    expect(toVendorSubmitterResult(null, null)).toEqual({ status: "unconfigured" });
  });

  it("a failed lookup is an error, never 'unconfigured'", () => {
    expect(toVendorSubmitterResult(null, { message: "permission denied" }).status).toBe("error");
  });

  it("carries only the envelope fields", () => {
    const r = toVendorSubmitterResult([{ ...row, notes: "internal", contact_email: "x@example.test" }], null);
    expect(r.status === "ok" && Object.keys(r.envelope).sort()).toEqual(
      ["contact_name", "contact_phone", "receiver_id", "receiver_name", "submitter_id", "submitter_name", "test_mode"],
    );
  });
});

describe("owner 837P built from the envelope lookup", () => {
  it("carries the submitter identifiers, UTN, both service lines and the diagnoses", () => {
    const r = toVendorSubmitterResult([row], null);
    if (r.status !== "ok") throw new Error("expected ok");
    const provider = {
      npi: "1234567893", tax_id: "123456789", organization_name: "TEST EMS LLC",
      address: "100 Main St", city: "Atlanta", state: "GA", zip: "30301", phone: "4045551212",
    };
    const edi = generateEDI837P([fixtureClaim({
      hcpcs_codes: ["A0428", "A0425"], hcpcs_modifiers: ["RJ"],
      base_charge: 293.5, mileage_charge: 74.64, total_charge: 368.14, loaded_miles: 8,
      origin_type: "residence", destination_type: "dialysis",
      icd10_codes: ["N18.6", "Z99.2"], diagnosis_codes: ["N18.6", "Z99.2"],
      auth_number: "UTNSYNTH0000001",
    })], new Map([["co-1", provider]]), {
      ...r.envelope, receiver_id: r.envelope.receiver_id ?? undefined, receiver_name: r.envelope.receiver_name ?? undefined,
      usage_indicator: "P",
    } as any);
    const segs = edi.split("~").map((x) => x.trim());
    expect(segs.find((x) => x.startsWith("ISA"))).toContain("SYNTHSUB01");
    expect(segs.find((x) => x.startsWith("GS"))).toContain("SYNTHSUB01");
    expect(edi).toContain("REF*G1*UTNSYNTH0000001");
    const sv1 = segs.filter((x) => x.startsWith("SV1"));
    expect(sv1).toHaveLength(2);
    expect(sv1[0]).toMatch(/^SV1\*HC:A0428:[^*]*RJ/);
    expect(sv1[1]).toMatch(/^SV1\*HC:A0425:[^*]*RJ[^*]*\*74\.64\*UN\*8\.0\*/);
    const hi = segs.find((x) => x.startsWith("HI")) ?? "";
    expect(hi).toContain("N186");
    expect(hi).toContain("Z992");
  });
});
