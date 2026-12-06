import { describe, it, expect } from "vitest";
import { computeExpectedAllowed } from "./expected-payment";

// Synthetic rows shaped like the CMS file.
const rows = [
  { hcpcs: "A0428", urban_rate: 373.55, rural_rate: 377.22, rural_lowest_quartile_rate: 462.47, rural_miles_1_17_rate: null },
  { hcpcs: "A0425", urban_rate: 9.33, rural_rate: 9.42, rural_lowest_quartile_rate: null, rural_miles_1_17_rate: 14.13 },
];

describe("computeExpectedAllowed", () => {
  it("urban: base + miles × urban rate, in cents", () => {
    expect(computeExpectedAllowed({ hcpcsCodes: ["A0428", "A0425"], ruralFlag: "U", loadedMiles: 10, rows }).expectedCents).toBe(37355 + 9330);
  });
  it("rural: first 17 miles at the 1–17 rate, rest at rural rate", () => {
    expect(computeExpectedAllowed({ hcpcsCodes: ["A0425"], ruralFlag: "R", loadedMiles: 20, rows }).expectedCents).toBe(1413 * 17 + 942 * 3);
  });
  it("super-rural uses the lowest-quartile base", () => {
    expect(computeExpectedAllowed({ hcpcsCodes: ["A0428"], ruralFlag: "B", loadedMiles: 0, rows }).expectedCents).toBe(46247);
  });
  it("returns null without a locality or miles", () => {
    expect(computeExpectedAllowed({ hcpcsCodes: ["A0428"], ruralFlag: null, loadedMiles: 1, rows }).expectedCents).toBeNull();
    expect(computeExpectedAllowed({ hcpcsCodes: ["A0425"], ruralFlag: "U", loadedMiles: null, rows }).expectedCents).toBeNull();
  });
});
