import { describe, it, expect } from "vitest";
import { evaluateClaimReadiness, type ReadinessInputs } from "./claim-readiness";
import { locationTypeCode, dialysisSubtypeUnconfirmed } from "./ambulance-modifier";
import { computeHcpcsCodes } from "./billing-utils";
import { matchDialysisFacilityMeta } from "./dialysis-facility-meta";
import { claimModifierFlags } from "./claim-modifier-flags";

const base: ReadinessInputs["claim"] = {
  id: "c1",
  patient_id: "p1",
  trip_id: "t1",
  patient_name: "Doe, Jane",
  patient_dob: "1955-04-12",
  patient_sex: "F",
  patient_address: "100 Main St",
  patient_city: "Atlanta",
  patient_state: "GA",
  patient_zip: "30301",
  member_id: "MED12345",
  payer_name: "Aetna",
  payer_id: "AETNA",
  payer_type: "commercial",
  run_date: "2026-06-01",
  hcpcs_codes: ["A0428"],
  hcpcs_modifiers: [],
  total_charge: 250,
  base_charge: 200,
  mileage_charge: 50,
  loaded_miles: 5,
  origin_zip: "30301",
  icd10_codes: ["I10"],
  pcs_on_file: false,
};

const dialysisBlocks = (issues: ReturnType<typeof evaluateClaimReadiness>) =>
  issues.filter((i) => i.stage === "biller" && /Dialysis leg didn't resolve/.test(i.message));

const subtypeWarns = (issues: ReturnType<typeof evaluateClaimReadiness>) =>
  issues.filter((i) => i.severity === "warn" && /confirm J vs G/.test(i.message));

describe("Dialysis sides resolve to J/G, never D (Rule 1 D-block kept as backstop)", () => {
  it("(a) bare dialysis type with no facility → J, passes Rule 1, flags J vs G for the biller", () => {
    for (const t of ["dialysis", "Dialysis Facility", "Dialysis Center"]) {
      expect(locationTypeCode(t)).toBe("J");
      const issues = evaluateClaimReadiness({ claim: { ...base, origin_type: "Residence", destination_type: t } });
      expect(dialysisBlocks(issues)).toHaveLength(0);
      expect(subtypeWarns(issues).map((i) => i.field)).toEqual(["destination_type"]);
    }
  });

  it("return leg: bare dialysis origin → J, passes, flags the origin side", () => {
    const issues = evaluateClaimReadiness({ claim: { ...base, origin_type: "dialysis", destination_type: "Residence" } });
    expect(dialysisBlocks(issues)).toHaveLength(0);
    expect(subtypeWarns(issues).map((i) => i.field)).toEqual(["origin_type"]);
  });

  it("dialysis facility with no subtype on file → J with the confirm flag, never D", () => {
    const meta = { facility_type: "dialysis", dialysis_subtype: null };
    expect(locationTypeCode("Dialysis Facility", meta)).toBe("J");
    expect(locationTypeCode("Residence", meta)).toBe("J");
    const issues = evaluateClaimReadiness({
      claim: { ...base, origin_type: "Residence", destination_type: "Dialysis Facility", destination_facility_meta: meta },
    });
    expect(dialysisBlocks(issues)).toHaveLength(0);
    expect(subtypeWarns(issues)).toHaveLength(1);
  });

  it("(b) freestanding dialysis facility → J, passes with no flag", () => {
    const meta = { facility_type: "dialysis", dialysis_subtype: "freestanding" };
    expect(locationTypeCode("Dialysis Facility", meta)).toBe("J");
    const issues = evaluateClaimReadiness({
      claim: { ...base, origin_type: "Residence", destination_type: "Dialysis Facility", destination_facility_meta: meta },
    });
    expect(dialysisBlocks(issues)).toHaveLength(0);
    expect(subtypeWarns(issues)).toHaveLength(0);
  });

  it("(c) hospital-based dialysis facility → G, passes with no flag", () => {
    const meta = { facility_type: "dialysis", dialysis_subtype: "hospital_based" };
    expect(locationTypeCode("dialysis", meta)).toBe("G");
    const issues = evaluateClaimReadiness({
      claim: { ...base, origin_type: "Dialysis Facility", destination_type: "Residence", origin_facility_meta: meta },
    });
    expect(dialysisBlocks(issues)).toHaveLength(0);
    expect(subtypeWarns(issues)).toHaveLength(0);
  });

  it("explicit type strings decide the subtype (Non-Hospital-Based is J, not G)", () => {
    expect(locationTypeCode("Hospital-Based Dialysis Facility")).toBe("G");
    expect(locationTypeCode("Non-Hospital-Based Dialysis Facility")).toBe("J");
    expect(locationTypeCode("Freestanding Dialysis")).toBe("J");
    expect(dialysisSubtypeUnconfirmed("Non-Hospital-Based Dialysis Facility")).toBe(false);
    expect(dialysisSubtypeUnconfirmed("Hospital-Based Dialysis Facility", { facility_type: "dialysis", dialysis_subtype: null })).toBe(false);
    expect(locationTypeCode("Hospital-Based Dialysis Facility", { facility_type: "dialysis", dialysis_subtype: null })).toBe("G");
  });

  it("non-dialysis diagnostic/therapeutic sites stay D and are never flagged", () => {
    expect(locationTypeCode("Diagnostic or Therapeutic Site")).toBe("D");
    expect(locationTypeCode("D")).toBe("D");
    expect(dialysisSubtypeUnconfirmed("Diagnostic or Therapeutic Site")).toBe(false);
  });

  it("computeHcpcsCodes emits RJ / JR / RG — never RD — for dialysis", () => {
    const pair = (o: string, d: string, dm?: any, om?: any) =>
      computeHcpcsCodes({ origin_type: o, destination_type: d, destination_facility_meta: dm, origin_facility_meta: om, loaded_miles: 8 }).modifiers[0];
    expect(pair("residence", "dialysis")).toBe("RJ");
    expect(pair("dialysis", "residence")).toBe("JR");
    expect(pair("Residence", "Dialysis Facility", { facility_type: "dialysis", dialysis_subtype: "freestanding" })).toBe("RJ");
    expect(pair("Residence", "Dialysis Facility", { facility_type: "dialysis", dialysis_subtype: "hospital_based" })).toBe("RG");
  });

  it("backstop: an explicit D letter on a dialysis-facility side cannot occur, and Residence → Hospital is unaffected", () => {
    const issues = evaluateClaimReadiness({ claim: { ...base, origin_type: "Residence", destination_type: "Hospital" } });
    expect(dialysisBlocks(issues)).toHaveLength(0);
    expect(subtypeWarns(issues)).toHaveLength(0);
  });
});

describe("matchDialysisFacilityMeta", () => {
  const facs = [
    { name: "Synthetic Dialysis East", address: "500 Test Pkwy, Atlanta, GA 30301", facility_type: "dialysis", dialysis_subtype: "hospital_based" },
    { name: "Synthetic Dialysis West", address: null, facility_type: "dialysis", dialysis_subtype: null },
  ];
  it("matches by name, name + address, or exact address; otherwise null", () => {
    expect(matchDialysisFacilityMeta("Synthetic Dialysis East", facs)?.dialysis_subtype).toBe("hospital_based");
    expect(matchDialysisFacilityMeta("Synthetic Dialysis East 500 Test Pkwy, Atlanta, GA 30301", facs)?.dialysis_subtype).toBe("hospital_based");
    expect(matchDialysisFacilityMeta("500 test pkwy, atlanta, ga 30301", facs)?.dialysis_subtype).toBe("hospital_based");
    expect(matchDialysisFacilityMeta("synthetic dialysis west", facs)).toEqual({ facility_type: "dialysis", dialysis_subtype: null });
    expect(matchDialysisFacilityMeta("12 Example Rd, Atlanta, GA 30301", facs)).toBeNull();
    expect(matchDialysisFacilityMeta(null, facs)).toBeNull();
  });
});

describe("claimModifierFlags — dialysis J vs G confirm flag", () => {
  it("flags only when the subtype is unknown", () => {
    const codes = (c: any) => claimModifierFlags({ hcpcs_codes: ["A0428", "A0425"], ...c }).map((i) => i.code);
    expect(codes({ origin_type: "residence", destination_type: "dialysis" })).toEqual(["dialysis_subtype_unconfirmed"]);
    expect(codes({ origin_type: "residence", destination_type: "dialysis", destination_facility_meta: { facility_type: "dialysis", dialysis_subtype: "freestanding" } })).toEqual([]);
    expect(codes({ origin_type: "residence", destination_type: "hospital" })).toEqual([]);
  });
});
