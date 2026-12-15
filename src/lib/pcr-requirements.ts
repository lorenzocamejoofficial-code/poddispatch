/**
 * Up-front list of everything a PCR needs before it can be submitted, so the
 * crew sees the gates before they hit one. Pure: the page passes in what it
 * already evaluates for the submit check, so the two can never disagree.
 */
export interface PcrRequirement {
  key: string;
  label: string;
  done: boolean;
  /** Short "how/when" note shown under an item that is not done yet. */
  hint?: string;
}

export interface PcrRequirementInput {
  /** Sections the transport rules mark as required, in page order. */
  requiredSections: { key: string; label: string; done: boolean }[];
  /** Patient Contact has been tapped (clinical sections unlock after it). */
  patientContactRecorded: boolean;
  /** At least one complete vitals set is saved (gate for At Destination). */
  hasSavedVitals: boolean;
  odometerAtScene: number | null | undefined;
  odometerAtDestination: number | null | undefined;
  /** Crew signatures are required for this PCR (crew assigned, not QA fix). */
  crewSignaturesRequired: boolean;
  crewSigned: boolean;
  /** Minimum narrative length for this transport, or null when none applies. */
  narrativeMinChars: number | null;
  narrativeLength: number;
}

/** Sections that stay open before Patient Contact is recorded. */
const ALWAYS_OPEN = new Set(["times", "patient_info", "billing", "signatures"]);

export function buildPcrRequirements(input: PcrRequirementInput): PcrRequirement[] {
  const items: PcrRequirement[] = input.requiredSections.map((s) => {
    let hint: string | undefined;
    if (s.key === "times") hint = "Tap each time in order, from Dispatched to In Service.";
    else if (s.key === "vitals") {
      hint = input.patientContactRecorded
        ? "Save one full set before you tap At Destination."
        : "Opens after Patient Contact. Save one full set before you tap At Destination.";
    } else if (!input.patientContactRecorded && !ALWAYS_OPEN.has(s.key)) hint = "Opens after you tap Patient Contact.";
    return { key: s.key, label: s.label, done: s.done, hint };
  });

  // 0 is a valid reading (trip counter reset); only a blank is missing.
  items.push({ key: "odometer_at_scene", label: "Odometer at Scene", done: input.odometerAtScene != null, hint: "Enter it in Times." });
  items.push({ key: "odometer_at_destination", label: "Odometer at Destination", done: input.odometerAtDestination != null, hint: "Enter it in Times." });

  if (input.crewSignaturesRequired) {
    items.push({ key: "crew_signatures", label: "Crew Signatures", done: input.crewSigned, hint: "Every crew member on this run signs at the bottom of this page." });
  }

  if (input.narrativeMinChars != null) {
    items.push({
      key: "narrative_length",
      label: `Narrative of at least ${input.narrativeMinChars} characters`,
      done: input.narrativeLength >= input.narrativeMinChars,
      hint: input.narrativeLength > 0 ? `${input.narrativeLength} of ${input.narrativeMinChars} so far.` : undefined,
    });
  }
  return items;
}
