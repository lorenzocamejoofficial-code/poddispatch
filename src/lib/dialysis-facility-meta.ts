/**
 * Match a trip location string to one of the company's dialysis facilities so
 * the Billing board resolves G/J from the same facility record the 837P
 * emitter uses (name prefix first, then exact normalized address).
 * Pure; callers pass only the active company's facilities.
 */
import { extractFacilityName } from "@/lib/edi-837p-generator";

export interface DialysisFacilityRow { name: string; address?: string | null; facility_type?: string | null; dialysis_subtype?: string | null }

const norm = (s: string | null | undefined) =>
  (s || "").toLowerCase().replace(/\s+/g, " ").replace(/[.,]+$/g, "").trim();

export function matchDialysisFacilityMeta(
  location: string | null | undefined,
  facilities: DialysisFacilityRow[],
): { facility_type: string; dialysis_subtype: string | null } | null {
  if (!location || !location.trim()) return null;
  const name = norm(extractFacilityName(location));
  const addr = norm(location);
  const hit =
    facilities.find((f) => f.facility_type === "dialysis" && !!name && norm(f.name) === name) ??
    facilities.find((f) => f.facility_type === "dialysis" && !!f.address && norm(f.address) === addr);
  return hit ? { facility_type: "dialysis", dialysis_subtype: hit.dialysis_subtype ?? null } : null;
}
