import { describe, it, expect } from "vitest";
import { claimModifierFlags } from "./claim-modifier-flags";

describe("claimModifierFlags", () => {
  it("has no flags for a consistent ground claim", () => {
    expect(claimModifierFlags({ hcpcs_codes: ["A0428", "A0425"], origin_type: "residence", destination_type: "hospital" })).toEqual([]);
  });
  it("flags missing origin/destination letters", () => {
    expect(claimModifierFlags({ hcpcs_codes: ["A0428", "A0425"], origin_type: null, destination_type: "hospital" }).map(i => i.code)).toEqual(["od_pair_missing"]);
  });
  it("flags missing mileage and multiple base codes", () => {
    const codes = claimModifierFlags({ hcpcs_codes: ["A0428", "A0426"], origin_type: "residence", destination_type: "hospital" }).map(i => i.code);
    expect(codes).toContain("multiple_base_codes");
    expect(codes).toContain("ground_mileage_missing");
  });
  it("ignores non-ambulance claims", () => {
    expect(claimModifierFlags({ hcpcs_codes: ["T2003"], origin_type: null, destination_type: null })).toEqual([]);
  });
});
