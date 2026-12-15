import { describe, it, expect } from "vitest";
import { unitLabel } from "./unit-label";

describe("unitLabel", () => {
  it("does not duplicate the word Unit", () => {
    expect(unitLabel("Unit 7")).toBe("Unit 7");
    expect(unitLabel("unit 7")).toBe("Unit 7");
    expect(unitLabel("UNIT #7")).toBe("Unit 7");
  });
  it("prefixes names that lack it", () => {
    expect(unitLabel("7")).toBe("Unit 7");
    expect(unitLabel("Medic 3")).toBe("Unit Medic 3");
  });
  it("handles a missing name", () => {
    expect(unitLabel("")).toBe("Unit");
    expect(unitLabel(null)).toBe("Unit");
  });
});
