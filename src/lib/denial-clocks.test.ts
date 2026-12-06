import { describe, it, expect } from "vitest";
import { computeDenialClocks, daysUntil } from "./denial-clocks";

describe("computeDenialClocks", () => {
  it("keeps timely filing (DOS + 12 months) separate from appeal clocks", () => {
    expect(computeDenialClocks("2026-01-15", "2026-03-01")).toEqual({
      timelyFilingDue: "2027-01-15", reopeningDue: "2027-03-01", redeterminationDue: "2026-07-04",
    });
  });
  it("handles missing dates", () => {
    expect(computeDenialClocks(null, null)).toEqual({ timelyFilingDue: null, reopeningDue: null, redeterminationDue: null });
    expect(daysUntil("2026-12-10", "2026-12-06")).toBe(4);
  });
});
