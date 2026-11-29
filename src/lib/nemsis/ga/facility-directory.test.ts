import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { bindGaDestination, facilityCoordinates, facilityDirectoryRows, gaDestinationFindings, loadGaFacilityDirectory } from './facility-directory';
import { buildGaEmsDataSet } from './exporter';
import { prepareGaPcr } from './pcr';
import { parseGaStateDataset } from './state-dataset';
import { gaSchematronDestinationCodes } from './destination-rule';

const xml = readFileSync('src/lib/nemsis/states/ga/GA_StateDataSet.xml', 'utf8');
const minimal = (body: string) => `<StateDataSet><sState><sState.01>13</sState.01></sState><sFacility><sFacilityGroup><sFacility.01>1</sFacility.01>${body}</sFacilityGroup></sFacility></StateDataSet>`;
const group = '<sFacility.FacilityGroup><sFacility.02>Test Reference Facility</sFacility.02><sFacility.03>TEST1</sFacility.03></sFacility.FacilityGroup>';
describe('Georgia facility directory', () => {
  it('preserves and identifies the three official dataset/Schematron discrepancies without changing codes', () => {
    const accepted = gaSchematronDestinationCodes(readFileSync('src/lib/nemsis/states/ga/GA_EMSDataSet.sch.xml','utf8'));
    expect(accepted.has('OEMS0104')).toBe(true);
    expect(loadGaFacilityDirectory(xml).filter(f => !accepted.has(f.code)).map(f => f.code).sort()).toEqual(['OEMS0520','OEMS0682','OEMS0691']);
  });
  it('imports all 2,950 facilities without filtering out-of-state facilities', () => {
    const rows = facilityDirectoryRows(loadGaFacilityDirectory(xml));
    expect(rows).toHaveLength(2950);
    expect(rows.some(f => f.state_fips === '12')).toBe(true);
    expect(rows.find(f => f.code === 'OEMS0104')).toMatchObject({ name: 'AnMed Health Medical Center', address: '800 North Fant Street', state_fips: '45', zip: '29621', county_fips: '45007', country: 'US', geocode: '34.511562,-82.648597', latitude: 34.511562, longitude: -82.648597, phone: '864-512-1000', cms_provider_number: '1244878' });
  });
  it('preserves geocodes even when no usable coordinate can be derived', () => {
    expect(facilityCoordinates('0,0')).toEqual({ latitude: 0, longitude: 0 });
    expect(facilityDirectoryRows([{ code: 'T', name: 'Test', geocode: 'invalid' }])[0]).toMatchObject({ geocode: 'invalid', latitude: null, longitude: null });
    expect(facilityCoordinates('91,0').latitude).toBeNull();
  });
  it('rejects duplicate codes, incomplete lists, non-GA datasets and entity declarations', () => {
    expect(() => loadGaFacilityDirectory(minimal(group + group))).toThrow();
    expect(() => loadGaFacilityDirectory(minimal(group.replace('<sFacility.03>TEST1</sFacility.03>', '')))).toThrow();
    expect(() => loadGaFacilityDirectory(minimal(group).replace('<sState.01>13', '<sState.01>45'))).toThrow();
    expect(() => loadGaFacilityDirectory('<!DOCTYPE StateDataSet>' + minimal(group))).toThrow();
    expect(() => loadGaFacilityDirectory(minimal(''))).toThrow();
  });
  it('binds and clears only eDisposition.02, leaving other PCR answers intact', () => {
    const original = { national: { 'ePayment.01': '2601009' }, customResults: [{ elementId: 'eHistory.901', pn: '8801019' }] };
    const bound = bindGaDestination(original, 'OEMS0104');
    expect(bound.national).toEqual({ 'ePayment.01': '2601009', 'eDisposition.02': 'OEMS0104' });
    expect(original.national).toEqual({ 'ePayment.01': '2601009' });
    expect(bindGaDestination(bound, '').national?.['eDisposition.02']).toBeUndefined();
    expect(bound.customResults).toEqual(original.customResults);
  });
  it('emits the selected Georgia code in live 3.5.0 XML', () => {
    const prepared = prepareGaPcr({ id: '00000000-0000-4000-8000-000000000001', ga_nemsis_json: bindGaDestination({}, 'OEMS0104') }, null,
      { agencyNumber: 'A0001', agencyState: '13', stateUniqueId: '11261', crew: [], customConfiguration: parseGaStateDataset(xml).customConfiguration });
    expect(buildGaEmsDataSet(prepared.input)).toContain('<eDisposition.02>OEMS0104</eDisposition.02>');
  });
  it('accepts listed codes, blocks unlisted codes and fails closed on lookup errors without values', () => {
    expect(gaDestinationFindings('OEMS0104', true, true)).toEqual([]);
    expect(gaDestinationFindings('', false, false)).toEqual([]);
    const findings = gaDestinationFindings('PRIVATE-VALUE', false, true);
    expect(findings[0].level).toBe('ERROR');
    expect(findings[0].elements).toEqual(['eDisposition.02']);
    expect(JSON.stringify(findings)).not.toContain('PRIVATE-VALUE');
    expect(gaDestinationFindings('OEMS0104', true, false)).toHaveLength(1);
  });
});