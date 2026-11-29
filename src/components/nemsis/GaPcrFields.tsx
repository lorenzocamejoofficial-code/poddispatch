import { GA_CUSTOM_FIELDS, GA_NATIONAL_FIELDS, GA_LISTS, GA_PRIOR_VITALS_OPTIONS } from '@/lib/nemsis/ga/ui-schema';
import type { GaPcrSnapshot } from '@/lib/nemsis/ga/pcr';
import type { EmsValue } from '@/lib/nemsis/ems-record';
import type { GaCustomResult } from '@/lib/nemsis/ga/exporter';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { useEffect, useState } from 'react';
import { gaFieldTargetPrefix } from '@/lib/nemsis/ga/field-targets';
import { GaDestinationPicker } from './GaDestinationPicker';
import { bindGaDestination } from '@/lib/nemsis/ga/facility-directory';

const display=(v:EmsValue|undefined)=>typeof v==='string'?v:v && 'pn' in v?`PN:${v.pn}`:v && 'nv' in v?`NV:${v.nv}`:'';
const decode=(v:string):EmsValue=>v.startsWith('PN:')?{pn:v.slice(3)}:v.startsWith('NV:')?{nv:v.slice(3)}:v;
function CodeSelect({id,label,value,options,disabled,onChange}:{id:string;label:string;value:string;options:[string,string][];disabled:boolean;onChange:(v:string)=>void}){
 return <div className="space-y-1"><Label htmlFor={id}>{label}</Label><Select value={value||'__blank'} onValueChange={v=>onChange(v==='__blank'?'':v)} disabled={disabled}><SelectTrigger id={id}><SelectValue placeholder="Not entered"/></SelectTrigger><SelectContent><SelectItem value="__blank">Not entered</SelectItem>{options.map(([code,text])=><SelectItem key={code} value={code}>{text}</SelectItem>)}</SelectContent></Select></div>;
}
export function GaPcrFields({snapshot,disabled,onChange,vitals,medications,procedures,crewIds,onCheck,checking,companyId,focus}:{snapshot:GaPcrSnapshot;disabled:boolean;onChange:(s:GaPcrSnapshot)=>void;vitals:Record<string,unknown>[];medications:Record<string,unknown>[];procedures:Record<string,unknown>[];crewIds:string[];focus?:{element:string;nonce:number}|null;onCheck:()=>void;checking:boolean;companyId:string}){
 const [open,setOpen]=useState(false);
 useEffect(()=>{
  const prefix=focus?gaFieldTargetPrefix(focus.element):null;if(!prefix)return;
  setOpen(true);
  const raf=requestAnimationFrame(()=>{const el=document.querySelector<HTMLElement>(`[id^="${prefix}"]`);if(!el)return;
   el.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'});el.focus({preventScroll:true});});
  return ()=>cancelAnimationFrame(raf);
 },[focus]);
 const setNational=(tag:string,value:string)=>{const national={...snapshot.national};if(value)national[tag]=decode(value);else delete national[tag];onChange({...snapshot,national});};
 const saveCustom=(r:GaCustomResult)=>{const customResults=(snapshot.customResults??[]).filter(x=>!(x.elementId===r.elementId && x.correlationId===r.correlationId));if(r.values?.length||r.nv||r.pn)customResults.push(r);onChange({...snapshot,customResults});};
 return <section className="space-y-4 border-t border-border py-4">
  <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">Georgia NEMT · 3.5.0</h3><Button type="button" variant="outline" onClick={()=>setOpen(!open)}>{open?'Close Georgia fields':'Georgia fields'}</Button><Button type="button" variant="outline" disabled={checking} onClick={onCheck}>{checking?'Checking…':'Check Georgia submission'}</Button></div>
  <GaDestinationPicker companyId={companyId} value={typeof snapshot.national?.['eDisposition.02']==='string'?snapshot.national['eDisposition.02']:''} disabled={disabled} onChange={code=>onChange(bindGaDestination(snapshot,code))} />
  {open && <div className="space-y-6">
   <div className="grid gap-4 sm:grid-cols-2">{GA_CUSTOM_FIELDS.flatMap(field=>{
    const scoped=field.id.startsWith('eMedications.')&&field.id!=='eMedications.910'?medications.map((m,i)=>({correlationId:String(m.id??`medication-${i}`),suffix:` · Medication ${i+1}`})):field.id==='eProcedures.10'?procedures.map((p,i)=>({correlationId:String(p.id??`procedure-${i}`),suffix:` · Procedure ${i+1}`})):field.id==='eCrew.02'?crewIds.map((id,i)=>({correlationId:id,suffix:` · Crew ${i+1}`})):field.id==='eVitals.28'?vitals.map((v,i)=>({correlationId:String(v.id??`vital-${i}`),suffix:` · Vitals ${i+1}`})):[{correlationId:undefined,suffix:''}];
    return scoped.map(scope=>{
     const id=`ga-${field.id}-${scope.correlationId??'record'}`;const current=(snapshot.customResults??[]).find(x=>x.elementId===field.id&&x.correlationId===scope.correlationId);
     const write=(change:Partial<GaCustomResult>)=>saveCustom({elementId:field.id,correlationId:scope.correlationId,...change});
     const pn=field.acceptedPN.map(code=>[`PN:${code}`,GA_LISTS['PN.NoneReported']?.find(x=>x[0]===code)?.[1]??Object.values(GA_LISTS).flat().find(x=>x[0]===code)?.[1]??`Pertinent negative ${code}`] as [string,string]);
     const options:[string,string][]=[...field.values.map(v=>[v.code,v.description??v.code] as [string,string]),...pn];
     if(field.recurrence==='9923003' && field.values.length){return <fieldset key={id} className="space-y-2"><legend className="text-sm font-medium">{field.title}{scope.suffix} <span className="text-xs text-muted-foreground">{field.id}</span></legend><div className="max-h-44 overflow-y-auto space-y-2">{field.values.map(v=><Label key={v.code} className="flex items-start gap-2"><Checkbox disabled={disabled} checked={current?.values?.includes(v.code)??false} onCheckedChange={checked=>write({values:checked?[...(current?.values??[]),v.code]:(current?.values??[]).filter(x=>x!==v.code)})}/>{v.description??v.code}</Label>)}</div>{pn.length>0&&<CodeSelect id={id+'-pn'} label="Pertinent negative" value={current?.pn?`PN:${current.pn}`:''} options={pn} disabled={disabled} onChange={v=>write(v?{pn:v.slice(3)}:{})}/>}</fieldset>;}
     return <div key={id} title={field.definition}>{field.values.length>0?<CodeSelect id={id} label={`${field.title}${scope.suffix} (${field.id})`} value={current?.pn?`PN:${current.pn}`:current?.values?.[0]??''} options={options} disabled={disabled} onChange={v=>write(v.startsWith('PN:')?{pn:v.slice(3)}:v?{values:[v]}:{})}/>:<div className="space-y-1"><Label htmlFor={id}>{field.title}{scope.suffix} ({field.id})</Label><Input id={id} disabled={disabled} value={current?.values?.[0]??''} onChange={e=>write(e.target.value?{values:[e.target.value]}:{})}/>{pn.length>0&&<CodeSelect id={id+'-pn'} label="Pertinent negative" value={current?.pn?`PN:${current.pn}`:''} options={pn} disabled={disabled} onChange={v=>write(v?{pn:v.slice(3)}:{})}/>}</div>}</div>;
    });
   })}</div>
   <h4 className="font-medium">Georgia submission details</h4><div className="grid gap-4 sm:grid-cols-2">{crewIds.map((id,i)=><div key={id} className="space-y-1"><Label htmlFor={`ga-license-${id}`}>Crew {i+1} · Georgia license (eCrew.01)</Label><Input id={`ga-license-${id}`} disabled={disabled} value={display(snapshot.national?.[`eCrew.01:${id}`])} onChange={e=>setNational(`eCrew.01:${id}`,e.target.value)}/></div>)}</div><div className="grid gap-4 sm:grid-cols-2">{GA_NATIONAL_FIELDS.filter(field=>field.tag!=='eDisposition.02').map(field=>{
    const options:[string,string][]=[...(field.list?GA_LISTS[field.list]??[]:[]),...(field.pn??[]).map(([c,l])=>[`PN:${c}`,l] as [string,string])];
    return options.length>0?<CodeSelect key={field.tag} id={`ga-national-${field.tag}`} label={`${field.label} (${field.tag})`} value={display(snapshot.national?.[field.tag])} options={options} disabled={disabled} onChange={v=>setNational(field.tag,v)}/>:<div key={field.tag} className="space-y-1"><Label htmlFor={`ga-national-${field.tag}`}>{field.label} ({field.tag})</Label><Input id={`ga-national-${field.tag}`} disabled={disabled} value={display(snapshot.national?.[field.tag])} onChange={e=>setNational(field.tag,e.target.value)}/></div>;
   })}{vitals.map((v,i)=><CodeSelect key={`prior-${String(v.id??i)}`} id={`ga-prior-${String(v.id??i)}`} label={`Obtained prior to this unit's EMS care · Vitals ${i+1} (eVitals.02)`} value={display(snapshot.national?.[`eVitals.02:${String(v.id??i)}`])} options={GA_PRIOR_VITALS_OPTIONS} disabled={disabled} onChange={value=>setNational(`eVitals.02:${String(v.id??i)}`,value)}/>)}{vitals.map((v,i)=>v.temperature!=null&&v.temperature!==''?<CodeSelect key={String(v.id??i)} id={`ga-temp-${String(v.id??i)}`} label={`Temperature method · Vitals ${i+1} (eVitals.25)`} value={display(snapshot.national?.[`eVitals.25:${String(v.id??i)}`])} options={GA_LISTS.MethodBodyTemp??[]} disabled={disabled} onChange={value=>setNational(`eVitals.25:${String(v.id??i)}`,value)}/>:null)}</div>
  </div>}
 </section>;
}
