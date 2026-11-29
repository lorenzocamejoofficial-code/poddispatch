/** Strict, source-schema-driven live GA rendering. Missing facts are never inferred. */
import { EMS_SECTION_SPECS, EMS_DEFINED_LISTS } from './schema.generated';
import type { EmsValue } from '../ems-record';
import type { DemSpec } from '../dem-schema';
import { xmlEscape } from '../xml-utils';
import type { ValidationFinding } from '../validation';
export interface GaSectionValues { fields:Record<string,EmsValue|EmsValue[]|undefined>; groups?:Record<string,GaSectionValues[]>; correlationId?:string; }
const present=(spec:DemSpec,data:GaSectionValues):boolean=>spec.kind==='field'?data.fields[spec.tag]!==undefined:!!data.groups?.[spec.tag]?.length || spec.children.some(s=>present(s,data));
export function renderGaLiveSections(data:GaSectionValues):{xml:string;findings:ValidationFinding[]} {
 const findings:ValidationFinding[]=[];
 const error=(tag:string)=>findings.push({level:'ERROR',source:'Georgia 3.5.0 schema',message:`${tag}: a schema-required value is missing or invalid.`,location:tag,elements:[tag],rule_id:`GA.SCHEMA.${tag}`});
 const render=(spec:DemSpec,node:GaSectionValues):string=>{
  if(spec.kind==='group'){
   const instances=node.groups?.[spec.tag];
   if(instances?.length)return instances.map(instance=>`<${spec.tag}${instance.correlationId?` CorrelationID="${xmlEscape(instance.correlationId)}"`:''}>${spec.children.map(s=>render(s,instance)).join('')}</${spec.tag}>`).join('');
   if(spec.min===0 && !present(spec,node))return '';
   return `<${spec.tag}>${spec.children.map(s=>render(s,node)).join('')}</${spec.tag}>`;
  }
  const raw=node.fields[spec.tag];const values=Array.isArray(raw)?raw:raw===undefined?[]:[raw];
  if(!values.length){
   if(spec.min===0)return '';
   const nv=spec.nv?.find(([code])=>code==='7701003')?.[0];
   if(spec.nillable && nv)return `<${spec.tag} xsi:nil="true" NV="${nv}"/>`;
   error(spec.tag);return '';
  }
  if(!spec.repeat && values.length>1)error(spec.tag);
  return values.map(value=>{
   if(typeof value==='object'){
    const kind='nv' in value?'NV':'PN', code='nv' in value?value.nv:value.pn;
    const allowed=kind==='NV'?spec.nv:spec.pn;
    if(!spec.nillable || !allowed?.some(([c])=>c===code))error(spec.tag);
    return `<${spec.tag} xsi:nil="true" ${kind}="${xmlEscape(code)}"/>`;
   }
   // Values are escaped, never interpolated into diagnostics.
   if(spec.list && !EMS_DEFINED_LISTS[spec.list]?.some(([code])=>code===value))error(spec.tag);
   return `<${spec.tag}>${xmlEscape(value)}</${spec.tag}>`;
  }).join('');
 };
 const xml=EMS_SECTION_SPECS.filter(s=>s.tag!=='DemographicGroup').map(s=>render(s,data)).join('');
 return {xml,findings};
}
