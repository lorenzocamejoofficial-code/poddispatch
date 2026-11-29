import { GA_BLOCKING_RULES } from './blocking-rules.generated';
import { parseSvrl,type ValidationFinding } from '../validation';
/** Drop all SVRL text/locations: they can contain PHI. Only source-defined IDs survive. */
export function sanitizeGaBlockingResults(svrl:string):ValidationFinding[]{
 return parseSvrl(svrl,'Georgia').map(f=>{
  const rule=f.rule_id?GA_BLOCKING_RULES[f.rule_id]:undefined;
  const elements=rule?.elements??[];
  return {level:'ERROR',source:'Georgia 3.5.0',message:rule?`${rule.role==='FATAL'?'FATAL: ':''}${elements.join(', ')||'PatientCareReport'}: Georgia blocking rule ${f.rule_id} failed.`:'PatientCareReport: Georgia blocking result could not be identified.',location:elements[0]??null,elements,rule_id:rule?f.rule_id:'GA.UNIT'};
 });
}