/** Georgia GEMSIS format bindings (pure). */
export const GA_STATE_CODE = "13";

/** Map eCrew.02 level code → required GA license letter. Unknown → null. */
export const GA_LICENSE_LETTER_BY_LEVEL: Record<string, string> = {
  "9925003": "R", // EMR → EMT-Responder
  "9925005": "E", // EMT
  "9925001": "A", // AEMT
  "9925002": "I", // EMT-Intermediate
  "9925007": "P", // Paramedic
  "9925033": "P", // Critical Care Paramedic holds a paramedic license
};

/** eCrew.01: one letter + 6 zero-padded digits (E001234). Strips "GA" prefixes and separators. */
export function formatGaLicense(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.trim().toUpperCase().replace(/[\s-]/g, "");
  if (s.startsWith("GA") && s.length > 2 && /^[A-Z]/.test(s.slice(2))) s = s.slice(2);
  const m = /^([A-Z])(\d{1,6})$/.exec(s);
  return m ? m[1] + m[2].padStart(6, "0") : null;
}

export function isGaLicense(s: string): boolean {
  return /^[A-Z]\d{6}$/.test(s);
}

/** True when the license letter matches the crew level (unknown levels are not judged). */
export function licenseMatchesLevel(license: string, levelCode: string): boolean {
  const want = GA_LICENSE_LETTER_BY_LEVEL[levelCode];
  return !want || license[0] === want;
}

/** eResponse.13: 5-digit zero-padded GA vehicle ID. */
export function formatGaUnitVid(raw: string | number | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  return /^\d{1,5}$/.test(s) ? s.padStart(5, "0") : null;
}
