import { describe, it, expect } from "vitest";
import { NARRATIVE_MIN_CHARS, hasSavedVitals, narrativeSectionComplete, sectionRequiredForSubmit, timesSectionComplete } from "./pcr-requirements";

const times = { dispatch_time: "t", at_scene_time: "t", left_scene_time: "t", arrived_dropoff_at: "t", in_service_time: "t" };

describe("PCR section indicators", () => {
  it("keeps Times incomplete until both odometer readings are entered", () => {
    expect(timesSectionComplete({ ...times, odometer_at_scene: null, odometer_at_destination: null })).toBe(false);
    expect(timesSectionComplete({ ...times, odometer_at_scene: 10, odometer_at_destination: null })).toBe(false);
    expect(timesSectionComplete({ ...times, odometer_at_scene: 10, odometer_at_destination: 22.4 })).toBe(true);
  });

  it("accepts 0 as a valid odometer reading", () => {
    expect(timesSectionComplete({ ...times, odometer_at_scene: 0, odometer_at_destination: 12.4 })).toBe(true);
  });

  it("keeps Times incomplete while a required time is missing", () => {
    expect(timesSectionComplete({ ...times, in_service_time: null, odometer_at_scene: 0, odometer_at_destination: 1 })).toBe(false);
  });

  it("requires the narrative minimum where one applies", () => {
    expect(NARRATIVE_MIN_CHARS).toBe(150);
    expect(narrativeSectionComplete("x".repeat(149), 150)).toBe(false);
    expect(narrativeSectionComplete("x".repeat(150), 150)).toBe(true);
    expect(narrativeSectionComplete("short", null)).toBe(true);
    expect(narrativeSectionComplete("   ", null)).toBe(false);
  });

  it("shows optional vitals as required, because At Destination needs a saved set", () => {
    const ctx = { narrativeLength: 0, narrativeMinChars: null };
    expect(sectionRequiredForSubmit("vitals", "optional", ctx)).toBe(true);
    expect(sectionRequiredForSubmit("equipment", "optional", ctx)).toBe(false);
    expect(sectionRequiredForSubmit("vitals", "locked", ctx)).toBe(false);
    expect(hasSavedVitals({ vitals_json: [{ timestamp: "t" }] })).toBe(true);
    expect(hasSavedVitals({ vitals_json: [{ timestamp: "t", saved: false }] })).toBe(false);
    expect(hasSavedVitals({ vitals_json: [] })).toBe(false);
  });

  it("shows an optional narrative as required only once started under a minimum", () => {
    expect(sectionRequiredForSubmit("narrative", "optional", { narrativeLength: 0, narrativeMinChars: 150 })).toBe(false);
    expect(sectionRequiredForSubmit("narrative", "optional", { narrativeLength: 20, narrativeMinChars: 150 })).toBe(true);
    expect(sectionRequiredForSubmit("narrative", "optional", { narrativeLength: 20, narrativeMinChars: null })).toBe(false);
  });
});
