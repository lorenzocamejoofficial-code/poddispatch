import { describe, it, expect } from "vitest";
import { evaluateDispatchDocuments } from "./document-sufficiency";

const goodPcs = { present: true, signed: true, signerCredentialed: true, sectionsComplete: true, certificationDate: "2026-11-01" };

describe("evaluateDispatchDocuments", () => {
  it("flags a recurring dialysis patient past 3 round trips with no affirmed UTN", () => {
    const r = evaluateDispatchDocuments({ runDate: "2026-12-01", pcsRequired: true, pcs: goodPcs, rsnatApplies: true, roundTripsUsedIncludingThis: 4 });
    expect(r.issues.map((i) => i.code)).toContain("pa_missing_past_grace");
  });
  it("allows round trip 3 without a UTN", () => {
    const r = evaluateDispatchDocuments({ runDate: "2026-12-01", pcsRequired: true, pcs: goodPcs, rsnatApplies: true, roundTripsUsedIncludingThis: 3 });
    expect(r.level).toBe("ok");
  });
  it("blocks an expired PCS (61 days) and allows 60", () => {
    expect(evaluateDispatchDocuments({ runDate: "2027-01-01", pcsRequired: true, pcs: goodPcs, rsnatApplies: false }).issues.map((i) => i.code)).toContain("pcs_expired");
    expect(evaluateDispatchDocuments({ runDate: "2026-12-31", pcsRequired: true, pcs: goodPcs, rsnatApplies: false }).level).toBe("ok");
  });
  it("blocks an incomplete or unsigned PCS", () => {
    const r = evaluateDispatchDocuments({ runDate: "2026-12-01", pcsRequired: true, pcs: { ...goodPcs, signed: false, sectionsComplete: false }, rsnatApplies: false });
    expect(r.level).toBe("block");
    expect(r.issues.map((i) => i.code)).toEqual(expect.arrayContaining(["pcs_unsigned", "pcs_incomplete"]));
  });
  it("blocks past the authorized cap and allows N of N", () => {
    const pa = { status: "affirmed" as const, hasUtn: true, windowStart: "2026-11-01", windowEnd: "2026-12-30", authorizedRoundTrips: 40 };
    expect(evaluateDispatchDocuments({ runDate: "2026-12-01", pcsRequired: false, pcs: null, rsnatApplies: true, priorAuth: pa, roundTripsUsedIncludingThis: 40 }).level).toBe("ok");
    expect(evaluateDispatchDocuments({ runDate: "2026-12-01", pcsRequired: false, pcs: null, rsnatApplies: true, priorAuth: pa, roundTripsUsedIncludingThis: 41 }).level).toBe("block");
  });
  it("blocks a run after the PA window", () => {
    const pa = { status: "affirmed" as const, hasUtn: true, windowStart: "2026-10-01", windowEnd: "2026-11-29" };
    expect(evaluateDispatchDocuments({ runDate: "2026-12-01", pcsRequired: false, pcs: null, rsnatApplies: true, priorAuth: pa, roundTripsUsedIncludingThis: 1 }).issues[0].code).toBe("pa_expired");
  });
  it("reports an unconfigured checklist and adds nothing for it", () => {
    const r = evaluateDispatchDocuments({ runDate: "2026-12-01", pcsRequired: false, pcs: null, rsnatApplies: false });
    expect(r).toEqual({ level: "ok", issues: [], checklistConfigured: false });
  });
  it("applies biller-configured checklist severities", () => {
    const r = evaluateDispatchDocuments({ runDate: "2026-12-01", pcsRequired: false, pcs: null, rsnatApplies: false, checklist: [{ id: "h", label: "H&P", severity: "flag", satisfied: false }] });
    expect(r.level).toBe("flag");
    expect(r.checklistConfigured).toBe(true);
  });
});
