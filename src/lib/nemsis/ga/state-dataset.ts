/**
 * Loader scaffold for Georgia's GA_StateDataSet.xml and facility list.
 * Pure parsing only — the files are supplied separately and dropped into
 * src/lib/nemsis/states/ga/. Element paths below follow the NEMSIS
 * StateDataSet layout and must be confirmed against the supplied file.
 */
export interface GaFacility { code: string; name: string; type?: string; county?: string; zip?: string }
export interface GaStateDataset {
  /** Element IDs the state marks as collected/required (sElement.01). */
  requiredElements: string[];
  /** Custom element IDs declared in the state custom configuration. */
  customElements: string[];
  facilities: GaFacility[];
}

const text = (xml: string, tag: string): string | undefined => {
  const m = new RegExp(`<${tag.replace(/\./g, "\\.")}(?:\\s[^>]*)?>([^<]*)</`).exec(xml);
  return m?.[1].trim() || undefined;
};
const all = (xml: string, tag: string) =>
  [...xml.matchAll(new RegExp(`<${tag.replace(/\./g, "\\.")}(?:\\s[^>]*)?>([^<]*)</`, "g"))].map((m) => m[1].trim()).filter(Boolean);
const blocks = (xml: string, tag: string) =>
  [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g"))].map((m) => m[1]);

export function parseGaStateDataset(xml: string): GaStateDataset {
  const customElements = [...xml.matchAll(/CustomElementID="([^"]+)"/g)].map((m) => m[1]);
  const facilities: GaFacility[] = [];
  for (const g of blocks(xml, "sFacility")) {
    const type = text(g, "sFacility.01");
    for (const f of blocks(g, "sFacility.FacilityGroup")) {
      const code = text(f, "sFacility.03"), name = text(f, "sFacility.02");
      if (code && name) facilities.push({ code, name, type, county: text(f, "sFacility.09"), zip: text(f, "sFacility.08") });
    }
  }
  return { requiredElements: [...new Set(all(xml, "sElement.01"))], customElements: [...new Set(customElements)], facilities };
}

/** CSV facility import: header row must contain `code` and `name` (case-insensitive). */
export function parseGaFacilityCsv(csv: string): { facilities: GaFacility[]; errors: string[] } {
  const rows = csv.split(/\r?\n/).filter((l) => l.trim());
  const errors: string[] = [];
  if (!rows.length) return { facilities: [], errors: ["File is empty."] };
  const split = (l: string) => (l.match(/("([^"]|"")*"|[^,]*)(,|$)/g) ?? []).slice(0, -1).map((c) => c.replace(/,$/, "").replace(/^"|"$/g, "").replace(/""/g, '"').trim());
  const head = split(rows[0]).map((h) => h.toLowerCase());
  const ix = (k: string) => head.indexOf(k);
  if (ix("code") < 0 || ix("name") < 0) return { facilities: [], errors: ["Header must include code and name columns."] };
  const seen = new Set<string>(), facilities: GaFacility[] = [];
  rows.slice(1).forEach((r, i) => {
    const c = split(r), code = c[ix("code")], name = c[ix("name")];
    if (!code || !name) { errors.push(`Row ${i + 2}: missing code or name.`); return; }
    if (seen.has(code)) { errors.push(`Row ${i + 2}: duplicate code.`); return; }
    seen.add(code);
    const opt = (k: string) => (ix(k) >= 0 ? c[ix(k)] || undefined : undefined);
    facilities.push({ code, name, type: opt("type"), county: opt("county"), zip: opt("zip") });
  });
  return { facilities, errors };
}
