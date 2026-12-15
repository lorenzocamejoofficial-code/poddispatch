import { describe, it, expect } from "vitest";
import { buildPcrRequirements, type PcrRequirementInput } from "./pcr-requirements";

const base: PcrRequirementInput = {
  requiredSections: [
    { key: "times", label: "Times", done: false },
    { key: "vitals", label: "Vitals", done: false },
    { key: "narrative", label: "Narrative", done: false },
  ],
  patientContactRecorded: false,
  hasSavedVitals: false,
  odometerAtScene: null,
  odometerAtDestination: null,
  crewSignaturesRequired: true,
  crewSigned: false,
  narrativeMinChars: 150,
  narrativeLength: 0,
};

describe("buildPcrRequirements", () => {
  it("lists every gate up front on a brand-new PCR", () => {
    const keys = buildPcrRequirements(base).map((i) => i.key);
    expect(keys).toEqual(["times", "vitals", "narrative", "odometer_at_scene", "odometer_at_destination", "crew_signatures", "narrative_length"]);
    expect(buildPcrRequirements(base).every((i) => !i.done)).toBe(true);
  });

  it("tells the crew vitals are needed before At Destination", () => {
    const vitals = buildPcrRequirements(base).find((i) => i.key === "vitals")!;
    expect(vitals.hint).toContain("before you tap At Destination");
  });

  it("says clinical sections open after Patient Contact, until it is tapped", () => {
    expect(buildPcrRequirements(base).find((i) => i.key === "narrative")!.hint).toContain("Patient Contact");
    const after = buildPcrRequirements({ ...base, patientContactRecorded: true });
    expect(after.find((i) => i.key === "narrative")!.hint).toBeUndefined();
  });

  it("treats an odometer reading of 0 as entered", () => {
    const items = buildPcrRequirements({ ...base, odometerAtScene: 0, odometerAtDestination: 12.4 });
    expect(items.find((i) => i.key === "odometer_at_scene")!.done).toBe(true);
    expect(items.find((i) => i.key === "odometer_at_destination")!.done).toBe(true);
  });

  it("omits signatures and narrative length when they do not apply", () => {
    const keys = buildPcrRequirements({ ...base, crewSignaturesRequired: false, narrativeMinChars: null }).map((i) => i.key);
    expect(keys).not.toContain("crew_signatures");
    expect(keys).not.toContain("narrative_length");
  });

  it("marks the narrative length done only at the minimum", () => {
    expect(buildPcrRequirements({ ...base, narrativeLength: 149 }).find((i) => i.key === "narrative_length")!.done).toBe(false);
    expect(buildPcrRequirements({ ...base, narrativeLength: 150 }).find((i) => i.key === "narrative_length")!.done).toBe(true);
  });
});
