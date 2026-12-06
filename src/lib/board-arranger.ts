/**
 * Whole-day arranger PREVIEW (pure, read-only). Orders unassigned runs by
 * run priority (tier, hard arrive-by, pickup), then places each on the top
 * eligible truck from the shared suggestTrucksForRun engine, carrying earlier
 * proposals forward so later runs see them. Never writes or assigns — the
 * dispatcher accepts proposals one at a time through the normal assign path.
 * Down/out-of-service trucks are excluded by the engine (downForDay).
 */
import { suggestTrucksForRun, type SuggestionRun, type TruckCandidate } from "./truck-suggestion";
import { deriveRunPriority, type RunPriorityInput } from "./run-priority";
import type { FeasibilityBuffers } from "./schedule-feasibility";

export const MAX_RUNS_PER_TRUCK = 10;

export interface ArrangerRun { run: SuggestionRun; priority: RunPriorityInput; pickupMinutes: number | null }
export interface Proposal { legId: string; truckId: string; tier: number; reasons: string[] }
export interface Unplaced { legId: string; reason: string }

export function arrangeDay(runs: ArrangerRun[], candidates: TruckCandidate[], buffers: FeasibilityBuffers): { proposals: Proposal[]; unplaced: Unplaced[] } {
  const working = candidates.map((c) => ({ ...c, assignedRuns: [...c.assignedRuns] }));
  const ordered = runs
    .map((r) => ({ r, p: deriveRunPriority(r.priority) }))
    .sort((a, b) =>
      a.p.tier - b.p.tier ||
      (a.p.hardArriveBy ?? 1e9) - (b.p.hardArriveBy ?? 1e9) ||
      (a.r.pickupMinutes ?? 1e9) - (b.r.pickupMinutes ?? 1e9) ||
      String(a.r.run.legId).localeCompare(String(b.r.run.legId)));
  const proposals: Proposal[] = [];
  const unplaced: Unplaced[] = [];
  for (const { r, p } of ordered) {
    const open = working.filter((c) => c.assignedRuns.length < MAX_RUNS_PER_TRUCK);
    const { eligible, ineligible } = suggestTrucksForRun({ run: r.run, candidates: open, buffers });
    const best = eligible[0];
    if (!best) {
      unplaced.push({ legId: String(r.run.legId), reason: ineligible[0]?.reason ?? "No crewed truck with an open slot." });
      continue;
    }
    proposals.push({ legId: String(r.run.legId), truckId: best.truckId, tier: p.tier, reasons: best.reasons });
    working.find((c) => c.truckId === best.truckId)!.assignedRuns.push(r.run);
  }
  return { proposals, unplaced };
}
