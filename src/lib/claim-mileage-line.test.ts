import { describe, it, expect } from "vitest";
import { computeHcpcsCodes } from "./billing-utils";
import { detectClaimBlockers } from "./claim-blockers";
import { claimModifierFlags } from "./claim-modifier-flags";
import { checkModifierConsistency } from "./covered-od";
import { generateEDI837P } from "./edi-837p-generator";
import { fixtureClaim } from "./claim-parity.test";

// Synthetic dialysis A-leg (Residence → freestanding dialysis), 8 loaded miles.
const trip = {
  pcr_type: "non_emergency",
  service_level: "BLS",
  loaded_miles: 8,
  origin_type: "Residence",
  destination_type: "Dialysis Facility",
  destination_facility_meta: { facility_type: "dialysis", dialysis_subtype: "freestanding" },
};

const provider = {
  npi: "1234567893", tax_id: "123456789", organization_name: "TEST EMS LLC",
  address: "100 Main St", city: "Atlanta", state: "GA", zip: "30301", phone: "4045551212",
};
const submitter = {
  submitter_id: "SUB123", submitter_name: "TEST EMS LLC", contact_name: "Jane Doe",
  contact_phone: "4045551212", usage_indicator: "T" as const,
};

describe("ground mileage line (A0425) on generated claims", () => {
  const { codes, modifiers } = computeHcpcsCodes(trip);

  it("lists the base code first, then A0425, for a trip with loaded miles", () => {
    expect(codes).toEqual(["A0428", "A0425"]);
    expect(modifiers[0]).toBe("RJ");
  });

  it("omits A0425 when there are no loaded miles", () => {
    expect(computeHcpcsCodes({ ...trip, loaded_miles: 0 }).codes).toEqual(["A0428"]);
    expect(computeHcpcsCodes({ ...trip, loaded_miles: null }).codes).toEqual(["A0428"]);
  });

  it("passes the mileage consistency check honestly; the check still flags a base code alone", () => {
    expect(claimModifierFlags({ hcpcs_codes: codes, hcpcs_modifiers: modifiers } as any)
      .some((f: any) => /A0425/.test(f.message ?? String(f)))).toBe(false);
    expect(checkModifierConsistency(["A0428"], "RJ").map((i) => i.code)).toContain("ground_mileage_missing");
    expect(checkModifierConsistency(codes, "RJ").map((i) => i.code)).not.toContain("ground_mileage_missing");
  });

  it("has no hard blockers when otherwise clean, so it can promote to Ready to Bill", () => {
    const claim = {
      id: "synthetic-claim", patient_id: "synthetic-patient", trip_id: "synthetic-trip",
      patient_name: "Synthetic Patient", patient_dob: "1950-01-01", patient_sex: "F",
      patient_address: "100 Test St, Atlanta, GA 30301", member_id: "1EG4TE5MK73",
      payer_type: "commercial", payer_name: "Synthetic Commercial", run_date: new Date().toISOString().slice(0, 10),
      total_charge: 368.14, base_charge: 293.5, mileage_charge: 74.64, loaded_miles: 8,
      hcpcs_codes: codes, hcpcs_modifiers: modifiers, icd10_codes: ["N18.6", "Z99.2"],
      origin_type: trip.origin_type, destination_type: trip.destination_type, origin_zip: "30301",
    };
    expect(detectClaimBlockers(claim)).toEqual([]);
  });

  it("emits both SV1 lines on the 837P: base with RJ, and A0425 with units = loaded miles", () => {
    const edi = generateEDI837P([fixtureClaim({
      hcpcs_codes: codes, hcpcs_modifiers: modifiers,
      base_charge: 293.5, mileage_charge: 74.64, total_charge: 368.14, loaded_miles: 8,
      origin_type: "residence", destination_type: "dialysis",
      icd10_codes: ["N18.6", "Z99.2"], diagnosis_codes: ["N18.6", "Z99.2"],
    })], new Map([["co-1", provider]]), submitter);
    const sv1 = edi.split("~").map((s) => s.trim()).filter((s) => s.startsWith("SV1"));
    expect(sv1).toHaveLength(2);
    expect(sv1[0]).toMatch(/^SV1\*HC:A0428:[^*]*RJ[^*]*\*293\.5\d?\*UN\*1\*/);
    expect(sv1[1]).toMatch(/^SV1\*HC:A0425:[^*]*RJ[^*]*\*74\.64\*UN\*8\.0\*/);
  });
});
