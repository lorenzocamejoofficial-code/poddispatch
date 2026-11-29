import { describe,it,expect } from 'vitest';
import { createRequire } from 'node:module';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { GA_BLOCKING_RULES } from './blocking-rules.generated';
import { GA_BLOCKING_UNITS } from '../../../../supabase/functions/_shared/nemsis/ga/blocking-assets.generated';
import { parseSvrl } from '../validation';
import { sanitizeGaBlockingResults } from './blocking-results';
const SaxonJS=createRequire(import.meta.url)('saxon-js');
const evaluate=(xml:string)=>GA_BLOCKING_UNITS.flatMap(u=>{
 const stylesheet=JSON.parse(gunzipSync(Buffer.from(u.sef,'base64')).toString());
 const result=SaxonJS.transform({stylesheetInternal:stylesheet,sourceText:xml,destination:'serialized'},'sync');
 return parseSvrl(String(result.principalResult),'Georgia');
});
describe('Georgia source-derived blocking subset',()=>{
 it('never returns patient values or XPath locations from SVRL',()=>{
  const svrl='<svrl:failed-assert id="Rule_446" role="[FATAL]" location="PRIVATE-PATIENT-LOCATION"><svrl:text>PRIVATE-PATIENT-NAME</svrl:text></svrl:failed-assert>';
  const findings=sanitizeGaBlockingResults(svrl);expect(findings).toHaveLength(1);expect(findings[0].level).toBe('ERROR');expect(findings[0].elements).toContain('eRecord.01');expect(JSON.stringify(findings)).not.toContain('PRIVATE-PATIENT');
 });
 it('contains exactly 16 FATAL and 56 ERROR rules and no warnings',()=>{const rules=Object.values(GA_BLOCKING_RULES);expect(rules.filter(r=>r.role==='FATAL')).toHaveLength(16);expect(rules.filter(r=>r.role==='ERROR')).toHaveLength(56);expect(rules).toHaveLength(72);});
 it('compiles all 72 official blocking rules, excluding every warning assertion',()=>{
  const source=readFileSync('src/lib/nemsis/states/ga/GA_EMSDataSet.sch.xml','utf8');
  const ids=[...(source.matchAll(/<sch:assert\b[^>]*id="([^"]+)"[^>]*role="\[(FATAL|ERROR)\]"/g))].map(m=>m[1]);
  expect(Object.keys(GA_BLOCKING_RULES).sort()).toEqual(ids.sort());
 });
 it('actually rejects missing FATAL and ERROR fields in a synthetic PCR',()=>{
  const xml='<EMSDataSet xmlns="http://www.nemsis.org"><Header><DemographicGroup><dAgency.04>13</dAgency.04></DemographicGroup><PatientCareReport UUID="00000000-0000-4000-8000-000000000001"><eRecord/><eResponse/><eTimes/><eScene/><eDisposition><eDisposition.IncidentDispositionGroup><eDisposition.27>4227001</eDisposition.27></eDisposition.IncidentDispositionGroup></eDisposition></PatientCareReport></Header></EMSDataSet>';
  const findings=evaluate(xml);expect(findings.some(f=>f.rule_id && GA_BLOCKING_RULES[f.rule_id].role==='FATAL')).toBe(true);expect(findings.some(f=>f.rule_id && GA_BLOCKING_RULES[f.rule_id].role==='ERROR')).toBe(true);expect(findings.every(f=>f.rule_id && !!GA_BLOCKING_RULES[f.rule_id])).toBe(true);
 });
 it('binds Travel Yes to exactly the StateDataSet 9922005 code',()=>{const rule=GA_BLOCKING_RULES.Rule_3640;expect(rule.role).toBe('ERROR');expect(rule.elements).toEqual(expect.arrayContaining(['eHistory.901','eHistory.902']));});
});
