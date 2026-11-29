import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { GA_WARNING_RULES, GA_WARNING_UNIT_IDS, GA_DESTINATION_DISCREPANCY_CODES } from './warning-rules.generated';
import { GA_BLOCKING_RULES } from './blocking-rules.generated';
import { gaDestinationDiscrepancyFindings, gaSeverity, gaValidationScore, sanitizeGaWarningResults } from './warning-results';
import type { ValidationFinding } from '../validation';

const sch = readFileSync('src/lib/nemsis/states/ga/GA_EMSDataSet.sch.xml', 'utf8');
const warn = (id: string): ValidationFinding => ({ level: 'WARNING', source: 'Georgia 3.5.0', message: 'x', location: null, elements: [], rule_id: id });
const ids = Object.keys(GA_WARNING_RULES);

describe('Georgia full ruleset inventory', () => {
  it('covers all 326 official assertions: 16 FATAL + 56 ERROR blocking and 254 WARNING', () => {
    const all = [...sch.matchAll(/<sch:assert\b[^>]*\bid="([^"]+)"[^>]*role="\[([A-Z]+)\]"/g)];
    expect(all).toHaveLength(326);
    const blocking = Object.values(GA_BLOCKING_RULES);
    expect(blocking.filter(r => r.role === 'FATAL')).toHaveLength(16);
    expect(blocking.filter(r => r.role === 'ERROR')).toHaveLength(56);
    expect(ids).toHaveLength(254);
    expect(new Set([...ids, ...Object.keys(GA_BLOCKING_RULES)]).size).toBe(326);
    expect(all.filter(m => m[2] === 'WARNING').map(m => m[1]).sort()).toEqual([...ids].sort());
    expect(GA_WARNING_UNIT_IDS).toHaveLength(4);
  });
  it('keeps the three dataset/destination-list discrepancies', () => {
    expect(GA_DESTINATION_DISCREPANCY_CODES).toEqual(['OEMS0520', 'OEMS0682', 'OEMS0691']);
    expect(gaDestinationDiscrepancyFindings('OEMS0682')[0]).toMatchObject({ level: 'WARNING', elements: ['eDisposition.02'] });
    expect(gaDestinationDiscrepancyFindings('OEMS0104')).toEqual([]);
  });
});

describe('Georgia warning results', () => {
  it('drops SVRL text and locations, keeping only the official static message', () => {
    const id = ids[0];
    const svrl = `<svrl:schematron-output xmlns:svrl="http://purl.oclc.org/dsdl/svrl"><svrl:failed-assert id="${id}" role="[WARNING]" location="/EMSDataSet[1]/Header[1]/PatientCareReport[1]/ePatient[1]/ePatient.02[1]"><svrl:text>Doe Jane 1950-01-01</svrl:text></svrl:failed-assert></svrl:schematron-output>`;
    const [f] = sanitizeGaWarningResults(svrl);
    expect(f.level).toBe('WARNING');
    expect(f.message).toContain(GA_WARNING_RULES[id].message);
    expect(JSON.stringify(f)).not.toMatch(/Doe|Jane|1950|ePatient\.02\[1\]/);
  });
  it('splits severities', () => {
    expect(gaSeverity({ ...warn('a'), level: 'ERROR', message: 'FATAL: eRecord.01: x' })).toBe('FATAL');
    expect(gaSeverity({ ...warn('a'), level: 'ERROR', message: 'eTimes.03: x' })).toBe('ERROR');
    expect(gaSeverity(warn('a'))).toBe('WARNING');
  });
});

describe('Georgia validation score (estimate)', () => {
  it('is 100 with no warnings and counts each failed rule once', () => {
    expect(gaValidationScore([], true)).toMatchObject({ score: 100, ready: true });
    expect(gaValidationScore([warn(ids[0]), warn(ids[0])], true)).toMatchObject({ score: 99, failedWarningRules: 1 });
  });
  it('passes at 12 failed rules (95) and fails at 13 (94)', () => {
    expect(gaValidationScore(ids.slice(0, 12).map(warn), true)).toMatchObject({ score: 95, ready: true });
    expect(gaValidationScore(ids.slice(0, 13).map(warn), true)).toMatchObject({ score: 94, ready: false });
  });
  it('is never ready with a blocker or an incomplete warning run', () => {
    expect(gaValidationScore([{ ...warn('x'), level: 'ERROR' }], true).ready).toBe(false);
    expect(gaValidationScore([], false)).toMatchObject({ score: null, ready: false });
  });
});

describe('compiled Georgia warning units', () => {
  it('execute against a synthetic PCR and return only official WARNING rule ids', async () => {
    const { createRequire } = await import('node:module');
    const { gunzipSync } = await import('node:zlib');
    const { GA_WARNING_UNITS } = await import('../../../../supabase/functions/ga-pcr-warning-unit/warning-assets.generated');
    const SaxonJS = createRequire(import.meta.url)('saxon-js');
    const xml = '<EMSDataSet xmlns="http://www.nemsis.org"><Header><DemographicGroup><dAgency.04>13</dAgency.04></DemographicGroup><PatientCareReport UUID="00000000-0000-4000-8000-000000000001"><eRecord/><eResponse/><eTimes><eTimes.01>2026-01-01T10:00:00-05:00</eTimes.01><eTimes.03>2026-01-01T09:00:00-05:00</eTimes.03></eTimes><eSituation/><eVitals/><eDisposition/></PatientCareReport></Header></EMSDataSet>';
    const findings = GA_WARNING_UNITS.flatMap(u => sanitizeGaWarningResults(String(SaxonJS.transform({ stylesheetInternal: JSON.parse(gunzipSync(Buffer.from(u.sef, 'base64')).toString()), sourceText: xml, destination: 'serialized' }, 'sync').principalResult)));
    expect(findings.length).toBeGreaterThan(0);
    expect(findings.every(f => f.level === 'WARNING' && !!f.rule_id && f.rule_id in GA_WARNING_RULES)).toBe(true);
    expect(gaValidationScore(findings, true).score).toBeLessThan(100);
  }, 60_000);
});
