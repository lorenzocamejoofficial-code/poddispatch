/** Georgia crew composition rules (pure). Levels are eCrew.02 codes, roles eCrew.03. */
export interface GaCrewMember { level?: string | null; roles?: string[] }
export type GaTransportMode = "ground" | "air";

const EMR = "9925003";
const PRIMARY_ROLES = new Set(["2403011", "2403013"]);
const AIR_MEDIC = new Set(["9925007", "9925033"]);
const AIR_CLINICIAN = new Set(["9925043", "9925037", "9925039", "9925027"]);

export function gaCrewViolations(crew: GaCrewMember[], mode: GaTransportMode): string[] {
  const out: string[] = [];
  const leveled = crew.filter((c) => !!c.level);
  if (leveled.length < 2) out.push(`${mode === "air" ? "Air" : "Ground ambulance"} transports require at least 2 crew members with a documented level (eCrew.02).`);
  if (mode === "ground") {
    if (crew.some((c) => c.level === EMR && (c.roles ?? []).some((r) => PRIMARY_ROLES.has(r))))
      out.push("An EMT-R may not be the primary patient caregiver.");
    if (leveled.length >= 2 && leveled.every((c) => c.level === EMR))
      out.push("Both crew members may not be at the EMT-R level.");
  } else {
    if (!leveled.some((c) => AIR_MEDIC.has(c.level!)) || !leveled.some((c) => AIR_CLINICIAN.has(c.level!)))
      out.push("Air transports require a Paramedic/Critical Care Paramedic plus an RN, NP, PA or physician.");
  }
  return out;
}
