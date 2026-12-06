import { describe, it, expect } from "vitest";
import { arrangeDay, type ArrangerRun } from "./board-arranger";
import type { TruckCandidate } from "./truck-suggestion";
import type { FeasibilityLeg } from "./schedule-feasibility";

const leg = (id: string, start: number, kind: "A" | "B" = "A"): FeasibilityLeg => ({
  legId: id, label: id, legKind: kind, scheduledPickup: start, predictedReturn: null, mustArriveBy: null, tripMinutes: 30, slotOrder: 0,
});
const ar = (id: string, start: number, legType = "A"): ArrangerRun => ({
  run: { ...leg(id, start, legType as any), service_level: "BLS", patient: { weight_lbs: 180 } },
  priority: { leg_type: legType }, pickupMinutes: start,
});
const truck = (id: string, o: Partial<TruckCandidate> = {}): TruckCandidate => ({
  truckId: id, service_level: "BLS", equipment: {}, crew: { member1: { sex: "M" }, member2: { sex: "M" } }, assignedRuns: [], ...o,
});
const buffers = { loadMinutes: 10, unloadMinutes: 10, graceMinutes: 15, minGapMinutes: 0 };

describe("arrangeDay", () => {
  it("carries earlier proposals forward so conflicting runs split across trucks", () => {
    const { proposals } = arrangeDay([ar("r1", 600), ar("r2", 610)], [truck("t1"), truck("t2")], buffers);
    expect(new Set(proposals.map((p) => p.truckId)).size).toBe(2);
  });
  it("never proposes an out-of-service truck and reports unplaced runs", () => {
    const { proposals, unplaced } = arrangeDay([ar("r1", 600)], [truck("t1", { downForDay: true })], buffers);
    expect(proposals).toEqual([]);
    expect(unplaced[0].legId).toBe("r1");
  });
  it("places a waiting return leg before a flexible run competing for the only slot", () => {
    const { proposals } = arrangeDay([ar("flex", 600, "A"), ar("ret", 605, "B")], [truck("t1")], buffers);
    expect(proposals[0].legId).toBe("ret");
  });
  it("does not mutate the input candidates", () => {
    const t = truck("t1");
    arrangeDay([ar("r1", 600)], [t], buffers);
    expect(t.assignedRuns).toEqual([]);
  });
});
