import { describe, it, expect } from "vitest";
import { routeDenial } from "./denial-routing";

describe("routeDenial", () => {
  it("routes everything to needs_mapping with the shipped empty rule table", () => {
    expect(routeDenial(["CO-50"], ["N386"], [], "2026-12-01")).toEqual({ action: "needs_mapping", ruleId: null, dueDate: null });
  });
  it("prefers a RARC-specific rule and computes its deadline", () => {
    const rules = [
      { id: "a", carc: "50", action: "redetermination" as const, deadlineDays: 120 },
      { id: "b", carc: "50", rarc: "N386", action: "corrected_claim" as const },
    ];
    expect(routeDenial(["CO-50"], ["N386"], rules, "2026-12-01").ruleId).toBe("b");
    expect(routeDenial(["CO50"], [], rules, "2026-12-01")).toEqual({ action: "redetermination", ruleId: "a", dueDate: "2027-03-31" });
  });
});
