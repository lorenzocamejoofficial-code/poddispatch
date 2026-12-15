/**
 * "Unit 7" for a truck named "7", "Unit 7" or "unit 7" — never "Unit Unit 7".
 * Names that are not unit numbers ("Medic 3", "Truck A") keep their own word.
 */
export function unitLabel(truckName: string | null | undefined): string {
  const name = String(truckName ?? "").trim();
  if (!name) return "Unit";
  if (/^unit\b/i.test(name)) return name.replace(/^unit\b[\s#:-]*/i, "Unit ").trim();
  return `Unit ${name}`;
}
