import { locationTypeCode, dialysisSubtypeUnconfirmed, type FacilityMetaForModifier } from "@/lib/ambulance-modifier";
import { checkModifierConsistency, type ModifierIssue } from "@/lib/covered-od";

/**
 * Advisory modifier ↔ HCPCS flags for a claim card. Uses the same origin/destination
 * letters the 837P emitter computes; never blocks and never changes the claim.
 */
export function claimModifierFlags(c: {
  hcpcs_codes?: string[] | null;
  origin_type?: string | null;
  destination_type?: string | null;
  origin_facility_meta?: FacilityMetaForModifier;
  destination_facility_meta?: FacilityMetaForModifier;
}): ModifierIssue[] {
  let pair: string | null = null;
  try {
    pair = locationTypeCode(c.origin_type ?? null, c.origin_facility_meta) + locationTypeCode(c.destination_type ?? null, c.destination_facility_meta);
  } catch { pair = null; }
  const issues = checkModifierConsistency(c.hcpcs_codes ?? [], pair);
  if (
    dialysisSubtypeUnconfirmed(c.origin_type, c.origin_facility_meta) ||
    dialysisSubtypeUnconfirmed(c.destination_type, c.destination_facility_meta)
  ) {
    issues.push({
      code: "dialysis_subtype_unconfirmed",
      message: "dialysis site billed as freestanding (J) — confirm J vs hospital-based (G) on the facility",
    });
  }
  return issues;
}
