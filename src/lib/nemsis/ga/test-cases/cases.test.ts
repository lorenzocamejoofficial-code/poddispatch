import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseGaStateDataset } from '../state-dataset';
import { GA_TEST_CASES } from './cases';
import { buildGaTestCase, resolveValue } from './resolve';

const ds = parseGaStateDataset(readFileSync('src/lib/nemsis/states/ga/GA_StateDataSet.xml', 'utf8'));
const opts = { customConfiguration: ds.customConfiguration, agency: { state_unique_id: 'PENDING-GA-OEMS', agency_number: 'PENDING-GA-OEMS' }, software: { creator: 'PodDispatch', name: 'PodDispatch', version: '1.0' } };

describe('Georgia Test Cases 6A / 6B', () => {
  it('resolves document text only by exact Defined List match', () => {
    expect(resolveValue('eDisposition.21', { text: 'Dialysis Center' })).toBe('4221025');
    expect(() => resolveValue('eResponse.05', { text: 'Hospital-to-Hospital Transport' })).toThrow(/no single exact/);
  });
  it.each(GA_TEST_CASES)('$id renders with no schema findings and the document identifiers', tc => {
    const b = buildGaTestCase(tc, opts);
    expect(b.renderFindings).toEqual([]);
    expect(b.xml).toContain(`<eRecord.01>${tc.fields['eRecord.01']}</eRecord.01>`);
    expect(b.xml).toContain(`<eDisposition.02>${tc.fields['eDisposition.02']}</eDisposition.02>`);
    expect(b.xml).toContain('<eCrew.01>P012345</eCrew.01>');
  });
  it('uses state-file facility codes that exist in the Georgia StateDataSet', () => {
    const codes = new Set(ds.facilities.map(f => f.code));
    for (const tc of GA_TEST_CASES) expect(codes.has(String(tc.fields['eDisposition.02']))).toBe(true);
  });
  it('the generated report shows no FATAL findings and schema-valid XML', () => {
    const r = JSON.parse(readFileSync('tests/nemsis/ga-test-cases/report.json', 'utf8'));
    for (const id of ['6A', '6B']) { expect(r.cases[id].xsd).toBe('valid'); expect(r.cases[id].fatal).toEqual([]); }
  });
});
