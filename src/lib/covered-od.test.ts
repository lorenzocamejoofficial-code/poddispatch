import { describe, it, expect } from "vitest";
import { evaluateCoveredOriginDestination as od, checkModifierConsistency, COMPLIANCE_SIGNED_OFF } from "./covered-od";

describe("covered origin/destination (flag-only)", () => {
  it("stays unsigned so callers never block", () => expect(COMPLIANCE_SIGNED_OFF).toBe(false));
  it("flags residence to physician office and residence to diagnostic site", () => {
    expect(od("R", "P").covered).toBe(false);
    expect(od("R", "D").covered).toBe(false);
  });
  it("covers residence↔dialysis, any→hospital, hospital→home", () => {
    expect(od("R", "J").covered).toBe(true);
    expect(od("G", "R").covered).toBe(true);
    expect(od("S", "H").covered).toBe(true);
    expect(od("H", "R").covered).toBe(true);
    expect(od("N", "D").covered).toBe(true);
  });
  it("returns null when a letter is unknown", () => expect(od(null, "H").covered).toBeNull());
});

describe("modifier consistency", () => {
  it("is quiet for a valid ground claim", () => expect(checkModifierConsistency(["A0428", "A0425"], "RJ")).toEqual([]));
  it("flags missing pair, X origin and missing mileage", () => {
    expect(checkModifierConsistency(["A0428"], null)[0].code).toBe("od_pair_missing");
    expect(checkModifierConsistency(["A0428", "A0425"], "XH").map((i) => i.code)).toContain("od_x_origin");
    expect(checkModifierConsistency(["A0428"], "RH").map((i) => i.code)).toContain("ground_mileage_missing");
  });
});
