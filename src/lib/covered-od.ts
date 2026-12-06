/**
 * Medicare covered origin/destination check (pure, FLAG-ONLY).
 *
 * Source: 42 CFR 410.40(e) "Origin and destination requirements" and CMS
 * Pub 100-02 Ch.10 §10.3. Encoded at the modifier-letter level used by
 * ambulance-modifier.ts. This table is NOT yet signed off by compliance, so
 * every result is advisory: callers must never block on it (COMPLIANCE_SIGNED_OFF
 * stays false until sign-off is recorded in code review).
 *
 * Letters: D diagnostic/therapeutic site, E residential/custodial facility,
 * G hospital-based ESRD, H hospital, I transfer site, J free-standing ESRD,
 * N SNF, P physician office, R residence, S scene, X intermediate physician
 * office stop en route to hospital (destination only).
 */
export const COMPLIANCE_SIGNED_OFF = false;

const HOME = new Set(["R", "E"]);
const ESRD = new Set(["G", "J"]);

export interface CoveredOdResult {
  covered: boolean | null; // null = cannot evaluate (missing letters)
  reason: string;
  citation: string;
}

const CITE = "42 CFR 410.40(e)";

export function evaluateCoveredOriginDestination(origin: string | null | undefined, destination: string | null | undefined): CoveredOdResult {
  const o = String(origin ?? "").trim().toUpperCase();
  const d = String(destination ?? "").trim().toUpperCase();
  if (!o || !d) return { covered: null, reason: "Origin or destination type unknown.", citation: CITE };
  if (d === "X" ) return { covered: true, reason: "Intermediate physician-office stop en route to a hospital.", citation: CITE };
  if (o === "X") return { covered: false, reason: "X is a destination-only modifier.", citation: CITE };
  // (e)(1)/(2): any origin to hospital, CAH or SNF.
  if (d === "H" || d === "N") return { covered: true, reason: "Destination is a hospital or SNF.", citation: CITE };
  // (e)(3): hospital/CAH/SNF to the beneficiary's home.
  if ((o === "H" || o === "N") && HOME.has(d)) return { covered: true, reason: "Hospital or SNF to the beneficiary's home.", citation: CITE };
  // (e)(4): SNF to the nearest supplier of services not available at the SNF, and return.
  if ((o === "N" && (d === "D" || d === "P")) || ((o === "D" || o === "P") && d === "N")) {
    return { covered: true, reason: "SNF resident to/from a supplier of services not available at the SNF.", citation: CITE };
  }
  // (e)(5): ESRD beneficiary home to the nearest dialysis facility, and return.
  if ((HOME.has(o) && ESRD.has(d)) || (ESRD.has(o) && HOME.has(d))) {
    return { covered: true, reason: "ESRD beneficiary between home and a dialysis facility.", citation: CITE };
  }
  return { covered: false, reason: `${o}→${d} is not on the Medicare covered origin/destination list. Review before billing Medicare.`, citation: CITE };
}

/** Ground/air ambulance base and mileage HCPCS that carry an O/D modifier pair. */
const AMBULANCE_HCPCS = new Set(["A0425", "A0426", "A0427", "A0428", "A0429", "A0430", "A0431", "A0432", "A0433", "A0434", "A0435", "A0436"]);
const LETTERS = new Set(["D", "E", "G", "H", "I", "J", "N", "P", "R", "S", "X"]);

export interface ModifierIssue { code: string; message: string }

/**
 * Modifier ↔ HCPCS consistency (advisory). `pair` is the two-letter O/D
 * modifier the emitter will use (ambulance-modifier.ts output).
 */
export function checkModifierConsistency(hcpcsCodes: string[], pair: string | null | undefined): ModifierIssue[] {
  const codes = hcpcsCodes.map((c) => c.trim().toUpperCase()).filter(Boolean);
  const ambulance = codes.filter((c) => AMBULANCE_HCPCS.has(c));
  const issues: ModifierIssue[] = [];
  if (!ambulance.length) return issues;
  const p = String(pair ?? "").trim().toUpperCase();
  if (p.length !== 2) {
    issues.push({ code: "od_pair_missing", message: "Ambulance HCPCS present but no two-letter origin/destination modifier." });
    return issues;
  }
  if (!LETTERS.has(p[0]) || !LETTERS.has(p[1])) issues.push({ code: "od_pair_invalid_letter", message: `Modifier ${p} uses a letter outside the CMS origin/destination set.` });
  if (p[0] === "X") issues.push({ code: "od_x_origin", message: "X may only be used as the destination letter." });
  const base = ambulance.filter((c) => !["A0425", "A0435", "A0436"].includes(c));
  if (base.length > 1) issues.push({ code: "multiple_base_codes", message: `More than one ambulance base code (${base.join(", ")}).` });
  if (base.length && !codes.includes("A0425") && ["A0426", "A0427", "A0428", "A0429", "A0432", "A0433", "A0434"].includes(base[0])) {
    issues.push({ code: "ground_mileage_missing", message: "Ground base code without A0425 mileage." });
  }
  return issues;
}
