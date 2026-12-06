import { describe, it, expect } from "vitest";
import { selectClaimUtn } from "./claim-utn";

const a = (o: any) => ({ status: "affirmed", utn: "UTNSYNTH-A", window_start: "2026-01-01", window_end: "2026-02-28", ...o });

describe("selectClaimUtn", () => {
  it("uses an affirmed request covering the date of service over the chart UTN", () => {
    expect(selectClaimUtn([a({})], "2026-01-15", "CHART1")).toBe("UTNSYNTH-A");
  });
  it("covers window boundary dates inclusively", () => {
    expect(selectClaimUtn([a({})], "2026-02-28", "CHART1")).toBe("UTNSYNTH-A");
    expect(selectClaimUtn([a({})], "2026-01-01", null)).toBe("UTNSYNTH-A");
  });
  it("falls back to the chart UTN when no affirmed window covers the date", () => {
    expect(selectClaimUtn([a({})], "2026-03-01", "CHART1")).toBe("CHART1");
  });
  it("ignores non-affirmed requests", () => {
    expect(selectClaimUtn([a({ status: "pending" }), a({ status: "expired" })], "2026-01-15", "CHART1")).toBe("CHART1");
  });
  it("returns null when neither source has a UTN", () => {
    expect(selectClaimUtn([], "2026-01-15", "  ")).toBeNull();
  });
  it("prefers the most recently decided covering request", () => {
    const old = a({ utn: "OLD", decision_at: "2026-01-01T00:00:00Z" });
    const neu = a({ utn: "NEW", decision_at: "2026-01-10T00:00:00Z" });
    expect(selectClaimUtn([old, neu], "2026-01-15", null)).toBe("NEW");
  });
});
