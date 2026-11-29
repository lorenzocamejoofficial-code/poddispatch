/**
 * NEMSIS export targets. The certified 3.5.1 path is the default and is not
 * changed by anything here; Georgia GEMSIS Elite (3.5.0) is a parallel target.
 */
export type NemsisTargetId = "nemsis-3.5.1" | "ga-3.5.0";

export interface NemsisTarget {
  id: NemsisTargetId;
  label: string;
  datasetVersion: "3.5.1" | "3.5.0";
  /** Value of the schemaVersion / xsi:schemaLocation build string. */
  schemaVersion: string;
  /** State-specific Schematron variant, if any. */
  stateVariant?: string;
  /** ANSI state code when the target is a state repository. */
  stateCode?: string;
}

export const NEMSIS_TARGETS: Record<NemsisTargetId, NemsisTarget> = {
  "nemsis-3.5.1": {
    id: "nemsis-3.5.1", label: "NEMSIS 3.5.1 (certified)",
    datasetVersion: "3.5.1", schemaVersion: "3.5.1.251001CP2",
  },
  "ga-3.5.0": {
    id: "ga-3.5.0", label: "Georgia GEMSIS Elite (NEMSIS 3.5.0)",
    datasetVersion: "3.5.0", schemaVersion: "3.5.0.251001CP6",
    stateVariant: "3.5.0.251001CP6_GA260904", stateCode: "13",
  },
};

export const DEFAULT_NEMSIS_TARGET: NemsisTargetId = "nemsis-3.5.1";

/** Unknown / missing values fall back to the certified default, never to GA. */
export function resolveNemsisTarget(id: string | null | undefined): NemsisTarget {
  return NEMSIS_TARGETS[(id ?? "") as NemsisTargetId] ?? NEMSIS_TARGETS[DEFAULT_NEMSIS_TARGET];
}

export function xsdLocation(t: NemsisTarget, dataset: "EMSDataSet" | "DEMDataSet"): string {
  return `https://nemsis.org/media/nemsis_v3/${t.schemaVersion}/XSDs/NEMSIS_XSDs/${dataset}_v3.xsd`;
}
