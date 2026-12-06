import { locationTypeCode } from "@/lib/ambulance-modifier";
import { checkModifierConsistency, type ModifierIssue } from "@/lib/covered-od";

/**
 * Advisory modifier ↔ HCPCS flags for a claim card. Uses the same origin/destination
 * letters the 837P emitter computes; never blocks and never changes the claim.
 */
export function claimModifierFlags(c: { hcpcs_codes?: string[] | null; origin_type?: string | null; destination_type?: string | null }): ModifierIssue[] {
  let pair: string | null = null;
  try { pair = locationTypeCode(c.origin_type ?? null) + locationTypeCode(c.destination_type ?? null); } catch { pair = null; }
  return checkModifierConsistency(c.hcpcs_codes ?? [], pair);
}
