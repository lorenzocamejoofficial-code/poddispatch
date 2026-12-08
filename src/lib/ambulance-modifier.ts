/**
 * Ambulance origin/destination modifier resolver — SINGLE SOURCE OF TRUTH.
 *
 * Maps a location type string (+ optional facility metadata) to the single-
 * letter CMS ambulance modifier code used in the SV1 O/D pair (CMS Pub 100-04
 * Ch. 15 §30).
 *
 * Letters: D, E, G, H, I, J, N, P, R, S, X.
 *
 * Priority:
 *   1. facilityMeta.facility_type === 'dialysis':
 *        hospital_based → G
 *        freestanding   → J
 *        unknown / null → explicit type string if it names the subtype, else J
 *   2. Fallback: substring match on the legacy `type` string.
 *
 * DIALYSIS NEVER RESOLVES TO D. A dialysis side (bare "dialysis" type string
 * or a dialysis facility) is G or J; when the subtype is unknown it defaults
 * to freestanding J and `dialysisSubtypeUnconfirmed()` reports it so billers
 * are asked to confirm J vs G. D is only a non-dialysis diagnostic or
 * therapeutic site (e.g. wound care).
 *
 * SINGLE-WRITER CONTRACT
 * ----------------------
 * This module is the canonical writer for the O/D pair that reaches every
 * downstream emitter:
 *   - src/lib/edi-837p-generator.ts   (SV1 modifier slot 1)
 *   - src/lib/claim-review-pdf.ts     (biller-review PDF)
 *   - src/lib/billing-utils.ts        (computeHcpcsCodes pre-claim)
 *
 * The DB function `public.derive_ambulance_modifier_letter` and the
 * `auto_create_claim_on_pcr_submit` trigger MIRROR these rules byte-for-byte
 * to pre-seed `claim_records.hcpcs_modifiers` at PCR submission. That value
 * is ADVISORY ONLY — it cannot reach the wire because both TS emitters
 * strip any persisted 2-letter location pair from `hcpcs_modifiers` and
 * recompute via this module before emission. Drift in the DB mirror
 * therefore cannot produce a divergent SV1 line. The TS module is the
 * source of truth; the DB trigger is a UI/back-stop seed.
 *
 * If you change rules here, sync the DB function in the next migration
 * (advisory parity), but understand that EDI/PDF output is governed solely
 * by this file.
 */

export type FacilityMetaForModifier = {
  facility_type?: string | null;
  dialysis_subtype?: string | null;
} | null | undefined;

/** Resolve a single-letter CMS ambulance origin/destination modifier code. */
/** G/J when a type string itself names the dialysis subtype, else null. */
function explicitDialysisLetter(type: string | null | undefined): "G" | "J" | null {
  const t = String(type ?? "").trim().toLowerCase();
  if (!t.includes("dialysis")) return null;
  // "Non-Hospital-Based" must be tested before "Hospital-Based" (substring).
  if (
    t.includes("non-hospital") || t.includes("non hospital") ||
    t.includes("freestanding") || t.includes("free-standing") || t.includes("free standing")
  ) return "J";
  if (t.includes("hospital-based") || t.includes("hospital based")) return "G";
  return null;
}

const isDialysisMeta = (m: FacilityMetaForModifier) =>
  String(m?.facility_type ?? "").trim().toLowerCase() === "dialysis";
const knownSubtype = (m: FacilityMetaForModifier) =>
  m?.dialysis_subtype === "hospital_based" || m?.dialysis_subtype === "freestanding";

/** True when this side of the trip is a dialysis site (type string or facility). */
export function isDialysisSide(type: string | null | undefined, facilityMeta?: FacilityMetaForModifier): boolean {
  return isDialysisMeta(facilityMeta) || String(type ?? "").toLowerCase().includes("dialysis");
}

/**
 * True when a dialysis side has no known hospital-based/freestanding status,
 * so locationTypeCode() fell back to the freestanding J default. Billers
 * should confirm J vs G on the facility record.
 */
export function dialysisSubtypeUnconfirmed(type: string | null | undefined, facilityMeta?: FacilityMetaForModifier): boolean {
  if (!isDialysisSide(type, facilityMeta)) return false;
  if (isDialysisMeta(facilityMeta) && knownSubtype(facilityMeta)) return false;
  return explicitDialysisLetter(type) === null;
}

export function locationTypeCode(
  type: string | null,
  facilityMeta?: FacilityMetaForModifier,
): string {
  if (isDialysisMeta(facilityMeta)) {
    if (facilityMeta!.dialysis_subtype === "hospital_based") return "G";
    if (facilityMeta!.dialysis_subtype === "freestanding") return "J";
    // Subtype unknown: never D. An explicit type string decides, else J.
    return explicitDialysisLetter(type) ?? "J";
  }
  if (!type || !type.trim()) {
    throw new Error(
      `ambulance-modifier: unmappable origin/destination type: ${JSON.stringify(type)} ` +
      `— upstream did not populate origin_type/destination_type.`
    );
  }
  const t = type.trim().toLowerCase();

  // Single-letter passthroughs (already CMS codes).
  if (/^[degghijnprsx]$/.test(t)) return t.toUpperCase();

  // E — Hospital emergency room (check BEFORE generic "hospital").
  if (t.includes("emergency room") || t.includes("hospital er") || t === "er") return "E";

  // G / J — dialysis never resolves to D. Explicit subtype string decides;
  // a bare "dialysis" defaults to freestanding J (see dialysisSubtypeUnconfirmed).
  if (t.includes("dialysis")) return explicitDialysisLetter(t) ?? "J";

  // D — Diagnostic/therapeutic site other than dialysis.
  if (t.includes("diagnostic") || t.includes("therapeutic")) return "D";

  // H — Hospital (general, inpatient, outpatient). Must come AFTER ER check.
  if (t.includes("hospital")) return "H";

  // N — Skilled nursing facility.
  if (t.includes("nursing") || t.includes("snf") || t.includes("skilled nursing")) return "N";

  // S — Scene of accident / acute event.
  if (t.includes("scene")) return "S";

  // P — Physician's office.
  if (t.includes("physician") || t.includes("doctor") || t.includes("clinic")) return "P";

  // X — Intermediate stop at a physician's office en route to hospital.
  if (t.includes("intermediate") && t.includes("physician")) return "X";

  // I — Site of transfer (intermediate stop, generic).
  if (t.includes("site of transfer") || t.includes("ift") || t.includes("intermediate")) return "I";

  // R — Residence and residence-equivalents.
  if (
    t.includes("residence") ||
    t.includes("home") ||
    t.includes("assisted living") ||
    t.includes("rehab") ||
    t.includes("apartment") ||
    t.includes("private")
  ) return "R";

  // No silent fallback. Loud failure mirrors NM109/SBR09 guards.
  throw new Error(
    `ambulance-modifier: unmappable origin/destination type: ${JSON.stringify(type)} ` +
    `— add an explicit mapping in locationTypeCode() to one of D/E/G/H/I/J/N/P/R/S/X.`
  );
}