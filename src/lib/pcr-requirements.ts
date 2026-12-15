/**
 * Completion rules behind the PCR's inline section indicators (red until
 * satisfied, green when done). Pure, and shared with the Submit check so an
 * indicator can never read green while Submit still blocks on that item.
 */

/** Minimum narrative length on ambulance-level transports (audit defense). */
export const NARRATIVE_MIN_CHARS = 150;

/** At least one complete vitals set is saved (the At Destination gate). */
export function hasSavedVitals(trip: { vitals_json?: unknown }): boolean {
  const vitals = trip.vitals_json;
  return Array.isArray(vitals) && vitals.some((v: any) => !!v?.timestamp && v?.saved !== false);
}

/**
 * Times is complete only with the five required times AND both odometer
 * readings, which are entered in that section. 0 is a valid reading
 * (trip counter reset); only a blank is missing.
 */
export function timesSectionComplete(trip: any): boolean {
  return !!(trip.dispatch_time && trip.at_scene_time && trip.left_scene_time && trip.arrived_dropoff_at && trip.in_service_time) &&
    trip.odometer_at_scene != null && trip.odometer_at_destination != null;
}

/** A narrative counts once written and, where a minimum applies, long enough. */
export function narrativeSectionComplete(narrative: string | null | undefined, minChars: number | null): boolean {
  const len = (narrative || "").trim().length;
  return len > 0 && (minChars == null || len >= minChars);
}

/**
 * Sections that read "required" on screen even where the transport rules call
 * them optional, because Submit depends on them anyway:
 *  - vitals: At Destination cannot be recorded without a saved set;
 *  - narrative: once started on a transport with a minimum, it must reach it.
 */
export function sectionRequiredForSubmit(
  cardType: string,
  ruleState: "required" | "optional" | "locked",
  ctx: { narrativeLength: number; narrativeMinChars: number | null },
): boolean {
  if (ruleState === "locked") return false;
  if (ruleState === "required") return true;
  if (cardType === "vitals") return true;
  if (cardType === "narrative") return ctx.narrativeMinChars != null && ctx.narrativeLength > 0;
  return false;
}
