import { EMS_SECTION_SPECS, EMS_DEFINED_LISTS } from '../schema.generated';
import type { DemSpec } from '../../dem-schema';
import type { EmsValue, EmsRecordData } from '../../ems-record';
import { renderGaLiveSections, type GaSectionValues } from '../live-sections';
import { buildGaEmsDataSet } from '../exporter';
import type { GaCustomElement } from '../state-dataset';
import type { GaTestCase, Txt } from './cases';

const specs = new Map<string, DemSpec & { kind: 'field' }>();
const walk = (s: DemSpec) => s.kind === 'field' ? specs.set(s.tag, s as DemSpec & { kind: 'field' }) : s.children.forEach(walk);
EMS_SECTION_SPECS.forEach(walk);
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
/** Applied because the PDFs print local times without an offset (see GA_TEST_CASE_EXTERNAL_INPUTS). */
export const GA_TEST_CASE_TZ = '-04:00';

/** Display text → code only by exact match in the element's 3.5.0 Defined List; otherwise throw. */
export function resolveValue(tag: string, v: Txt | string): EmsValue {
  if (typeof v === 'string') return /^eTimes\.|^eVitals\.01$|^eSituation\.01$/.test(tag) && /T\d\d:\d\d:\d\d$/.test(v) ? v + GA_TEST_CASE_TZ : v;
  if ('nv' in v) return { nv: v.nv };
  if ('pn' in v) return { pn: v.pn };
  if ('code' in v) return v.code;
  const list = specs.get(tag)?.list;
  const hits = list ? (EMS_DEFINED_LISTS[list] ?? []).filter(([, d]) => norm(d) === norm(v.text)) : [];
  if (hits.length !== 1) throw new Error(`${tag}: document text has no single exact Defined List match.`);
  return hits[0][0];
}
const resolveAll = (rec: Record<string, Txt | string | (Txt | string)[]>) =>
  Object.fromEntries(Object.entries(rec).map(([tag, v]) => [tag, Array.isArray(v) ? v.map(x => resolveValue(tag, x)) : resolveValue(tag, v)]));

const uuid = (hex: string) => `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;

export interface GaTestCaseBuild { xml: string; renderFindings: string[]; notRecordedFill: string[]; }
export function buildGaTestCase(tc: GaTestCase, opts: { customConfiguration: GaCustomElement[]; agency: { state_unique_id: string; agency_number: string };
  software: { creator: string; name: string; version: string } }): GaTestCaseBuild {
  const fields = { ...resolveAll(tc.fields), 'eRecord.02': opts.software.creator, 'eRecord.03': opts.software.name, 'eRecord.04': opts.software.version,
    'eResponse.01': opts.agency.agency_number } as GaSectionValues['fields'];
  const crewIds = tc.crew.map(c => c.license);
  const data: GaSectionValues = { fields, groups: {
    'eCrew.CrewGroup': tc.crew.map(c => ({ correlationId: c.license, fields: { 'eCrew.01': c.license, 'eCrew.02': resolveValue('eCrew.02', c.level), 'eCrew.03': c.roles.map(r => resolveValue('eCrew.03', r)) } })),
    'eVitals.VitalGroup': tc.vitals.map((v, i) => ({ correlationId: `vital-${i + 1}`, fields: resolveAll(v) as GaSectionValues['fields'] })),
  } };
  void crewIds;
  const { xml: sectionXml, findings } = renderGaLiveSections(data);
  const xml = buildGaEmsDataSet({ record: {} as EmsRecordData, sectionXml, agency: opts.agency, software: opts.software, pcrUuid: uuid(String(tc.fields['eRecord.01'])),
    customConfiguration: opts.customConfiguration, customResults: tc.custom });
  // Required elements the renderer filled with Not Recorded because the document is silent.
  const notRecordedFill = [...new Set([...sectionXml.matchAll(/<([ed][A-Za-z]+\.\d+) xsi:nil="true" NV="7701003"\/>/g)].map(m => m[1]))]
    .filter(tag => !(tag in tc.fields)).sort();
  return { xml, renderFindings: findings.map(f => f.message), notRecordedFill };
}
