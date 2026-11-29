/**
 * Loader scaffold for Georgia's GA_StateDataSet.xml and facility list.
 * Pure parsing only — the files are supplied separately and dropped into
 * src/lib/nemsis/states/ga/. Element paths below follow the NEMSIS
 * StateDataSet layout and must be confirmed against the supplied file.
 */
/** Facility fields per GA_StateDataSet.xml (confirmed): code=sFacility.03 (eDisposition.02 binds to it),
 *  name=.02, address=.07, cityCode=.08 (city code, e.g. 351615 = Atlanta), stateFips=.09, zip=.10, county(FIPS)=.11, country=.12,
 *  geocode=.13, phone=.15. Out-of-state facilities (SC, FL, …) are kept — never filtered to GA. */
export interface GaFacility {
  code: string; name: string; type?: string; county?: string; zip?: string;
  address?: string; cityCode?: string; stateFips?: string; country?: string; geocode?: string; phone?: string;
}

/** One state-declared custom element (seCustomConfiguration.CustomGroup). */
export interface GaCustomValue { code: string; description?: string; nemsisCode?: string }
export interface GaCustomElement {
  id: string; title: string; nemsisElement?: string; definition?: string;
  dataType?: string; recurrence?: string; usage?: string;
  values: GaCustomValue[]; acceptedNV: string[]; acceptedPN: string[];
  /** Inner XML of the group, verbatim, for lossless eCustomConfiguration emission. */
  innerXml: string;
}
export interface GaStateDataset {
  /** Element IDs the state marks as collected/required (sElement.01). */
  requiredElements: string[];
  /** Custom element IDs declared in the state custom configuration. */
  customElements: string[];
  customConfiguration: GaCustomElement[];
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

const attr = (open: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(open)?.[1];
const unescape = (v: string) => v.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

export function parseGaCustomConfiguration(xml: string): GaCustomElement[] {
  const out: GaCustomElement[] = [];
  for (const m of xml.matchAll(/<seCustomConfiguration\.CustomGroup\s+CustomElementID="([^"]+)"\s*>([\s\S]*?)<\/seCustomConfiguration\.CustomGroup>/g)) {
    const inner = m[2];
    const titleOpen = /<seCustomConfiguration\.01(\s[^>]*)?>/.exec(inner)?.[0] ?? "";
    const values = [...inner.matchAll(/<seCustomConfiguration\.06(\s[^>]*)?>([^<]*)<\//g)].map((v) => ({
      code: unescape(v[2].trim()), description: v[1] ? attr(v[1], "customValueDescription") : undefined, nemsisCode: v[1] ? attr(v[1], "nemsisCode") : undefined,
    }));
    out.push({
      id: m[1], title: unescape(text(inner, "seCustomConfiguration.01") ?? ""), nemsisElement: attr(titleOpen, "nemsisElement"),
      definition: text(inner, "seCustomConfiguration.02"), dataType: text(inner, "seCustomConfiguration.03"),
      recurrence: text(inner, "seCustomConfiguration.04"), usage: text(inner, "seCustomConfiguration.05"),
      values, acceptedNV: all(inner, "seCustomConfiguration.07"), acceptedPN: all(inner, "seCustomConfiguration.08"), innerXml: inner,
    });
  }
  return out;
}

export function parseGaStateDataset(xml: string): GaStateDataset {
  const customConfiguration = parseGaCustomConfiguration(xml);
  const customElements = [...new Set([...customConfiguration.map((c) => c.id), ...[...xml.matchAll(/CustomElementID="([^"]+)"/g)].map((m) => m[1])])];
  const facilities: GaFacility[] = [];
  // Real file: <sFacility><sFacilityGroup><sFacility.01/>…<sFacility.FacilityGroup/>…</sFacilityGroup></sFacility>
  const typeGroups = blocks(xml, "sFacilityGroup");
  for (const g of typeGroups.length ? typeGroups : blocks(xml, "sFacility")) {
    const type = text(g, "sFacility.01");
    for (const f of blocks(g, "sFacility.FacilityGroup")) {
      const code = text(f, "sFacility.03"), name = text(f, "sFacility.02");
      if (!code || !name) continue;
      const fac: GaFacility = { code, name: unescape(name), type, county: text(f, "sFacility.11"), zip: text(f, "sFacility.10") };
      const extra: [keyof GaFacility, string][] = [["address", "sFacility.07"], ["cityCode", "sFacility.08"], ["stateFips", "sFacility.09"], ["country", "sFacility.12"], ["geocode", "sFacility.13"], ["phone", "sFacility.15"]];
      for (const [k, t] of extra) { const v = text(f, t); if (v) (fac as unknown as Record<string, string>)[k] = unescape(v); }
      facilities.push(fac);
    }
  }
  return { requiredElements: [...new Set(all(xml, "sElement.01"))], customElements, customConfiguration, facilities };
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
