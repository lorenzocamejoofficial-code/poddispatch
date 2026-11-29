/** Georgia-only PCR snapshot mapping. Never used by the certified 3.5.1 exporter. */
import type { EmsRecordData, EmsValue } from '../ems-record';
import type { GaCustomElement } from './state-dataset';
import type { GaCustomResult, GaExportInput } from './exporter';
import { checkGaCustomResults } from './exporter';
import { validateGaSubmission } from './presubmit';
import { formatGaLicense, formatGaUnitVid } from './formats';
import { gaCrewViolations } from './crew-rules';
import type { ValidationFinding } from '../validation';
import { renderGaLiveSections, type GaSectionValues } from './live-sections';

export function gaMedicationEntries(raw: unknown): Record<string,unknown>[] {
 if (Array.isArray(raw)) return raw;
 if (raw && typeof raw === 'object' && 'entries' in raw && Array.isArray(raw.entries)) return raw.entries;
 return [];
}
export function gaProcedureEntries(raw: unknown): Record<string,unknown>[] {
 if (Array.isArray(raw)) return raw;
 if (!raw || typeof raw !== 'object' || !('performed' in raw) || !Array.isArray(raw.performed)) return [];
 return raw.performed.filter((v): v is string=>typeof v==='string' && v!=='None performed').map(name=>{
   let hash=2166136261; for(const c of name) hash=Math.imul(hash^c.charCodeAt(0),16777619);
   return {id:`procedure-${hash>>>0}`,name};
 });
}

export const GA_NEMT_IDS = ['eHistory.901','eHistory.902','eHistory.903','eHistory.904','eHistory.905','eHistory.906','ePatient.14','eDisposition.21','eHistory.05','itHistory.011','eHistory.06','eOutcome.03','itHistory.033','itHistory.005','eExam.04','eExam.05','eExam.07','eExam.09','eExam.11','eExam.12','eExam.16','eExam.20','eExam.06','eVitals.28','eMedications.910','eCrew.02','eDispatch.01','eMedications.10','eProcedures.10'] as const;
export interface GaPcrSnapshot { national?: Record<string, EmsValue>; customResults?: GaCustomResult[]; }
export interface GaPcrCrew { id: string; cert_level?: string | null; license?: string | null; }
export const GA_LEVELS: Record<string,string> = { EMR:'9925003', 'EMT-B':'9925005', 'EMT-A':'9925001', 'EMT-P':'9925007' };
export function gaAssignmentFindings(members: (GaPcrCrew | null | undefined)[]): string[] {
  const crew = members.filter((m): m is GaPcrCrew => !!m).map((m) => ({level: GA_LEVELS[m.cert_level ?? ''], roles: m.id === members[0]?.id ? ['2403013'] : ['2403003']}));
  const findings = gaCrewViolations(crew, 'ground');
  if (!members[0] || !GA_LEVELS[members[0].cert_level ?? '']) findings.push('eCrew.02/eCrew.03: Primary caregiver must have a documented level.');
  return findings;
}
export const NATIONAL_BINDINGS: Record<string,string> = {
 'eResponse.01':'response.agency_number','eResponse.05':'response.type_of_service','eResponse.07':'response.unit_transport_capability','eResponse.13':'response.vehicle_number','eResponse.14':'response.call_sign','eResponse.23':'response.response_mode',
 'eDispatch.01':'dispatch.complaint','ePayment.01':'payment.primary_method','ePayment.50':'payment.cms_service_level',
 'ePatient.15':'patient.age','ePatient.16':'patient.age_units','eSituation.11':'situation.primary_impression','eSituation.12':'situation.secondary_impressions','eArrest.12':'arrest.rosc','eInjury.01':'injury.cause','eInjury.03':'injury.trauma_triage_high','eInjury.04':'injury.trauma_triage_moderate',
 'eScene.19':'scene.zip','eScene.21':'scene.county','eSituation.02':'situation.possible_injury','eSituation.13':'situation.initial_acuity','eSituation.18':'situation.last_known_well',
 'eArrest.01':'arrest.cardiac_arrest','eDisposition.02':'disposition.destination.code','eDisposition.21':'disposition.destination_type','eDisposition.19':'disposition.acuity_at_release','eDisposition.27':'disposition.unit_disposition','eDisposition.28':'disposition.patient_evaluation','eDisposition.29':'disposition.crew_disposition','eDisposition.30':'disposition.transport_disposition','eDisposition.31':'disposition.refusal_reason','eDisposition.32':'disposition.level_of_care',
};
const leaf = (v: unknown): EmsValue | undefined => v == null || v === '' ? undefined : String(v);
const iso = (v: unknown) => typeof v === 'string' ? v.replace(/Z$/, '+00:00') : undefined;
const setPath = (root: Record<string,unknown>, path: string, value: unknown) => {
 const keys=path.split('.'); let node=root;
 for (const key of keys.slice(0,-1)) { if (!node[key]) node[key]={}; node=node[key] as Record<string,unknown>; }
 node[keys[keys.length-1]]=value;
};
export function gaCustomAnswer(results: GaCustomResult[], id: string): EmsValue | undefined {
 const r=results.find(x=>x.elementId===id && !x.correlationId);
 return r?.pn ? {pn:r.pn} : r?.nv ? {nv:r.nv} : r?.values?.[0];
}
export interface GaPcrContext { agencyNumber?: string | null; agencyState?: string | null; stateUniqueId?: string | null; unitNumber?: string | null; crew: GaPcrCrew[]; customConfiguration: GaCustomElement[]; }
export function prepareGaPcr(trip: Record<string,unknown>, patient: Record<string,unknown> | null, context: GaPcrContext): { input: GaExportInput; findings: ValidationFinding[] } {
 const snapshot=(trip.ga_nemsis_json ?? {}) as GaPcrSnapshot;
 const results=snapshot.customResults ?? [];
 // Missing clinical answers stay missing; no fabricated negatives or observations.
 const data: Record<string,unknown>={record_id:trip.id, response:{agency_number:context.agencyNumber, response_number:trip.id, vehicle_number:context.unitNumber, call_sign:context.unitNumber, odometer_scene:leaf(trip.odometer_at_scene), odometer_destination:leaf(trip.odometer_at_destination)}, dispatch:{}, payment:{}, scene:{}, situation:{}, injury:{}, arrest:{}, history:{}, vitals:[], protocols:[], medications:[], procedures:[], disposition:{destination:{},team_activation:[]}, outcome:{ed_procedures:[],hospital_procedures:[]}};
 for (const [tag,path] of Object.entries(NATIONAL_BINDINGS)) if (snapshot.national?.[tag] !== undefined) setPath(data,path,snapshot.national[tag]);
 for (const result of results) {
  const field=context.customConfiguration.find(c=>c.id===result.elementId);
  const mapped=field?.values.find(v=>v.code===result.values?.[0])?.nemsisCode;
  const path=NATIONAL_BINDINGS[result.elementId];
  if(mapped && path && snapshot.national?.[result.elementId]===undefined && !result.correlationId) setPath(data,path,mapped);
 }
 const response=data.response as Record<string,unknown>;
 response.vehicle_number=formatGaUnitVid(response.vehicle_number as string) ?? undefined;
 data.times={unit_notified:iso(trip.dispatch_time), unit_en_route:iso(trip.unit_enroute_time), unit_on_scene:iso(trip.at_scene_time), at_patient:iso(trip.patient_contact_time), left_scene:iso(trip.left_scene_time), at_destination:iso(trip.arrived_dropoff_at), back_in_service:iso(trip.in_service_time)};
 data.patient={first_name:leaf(patient?.first_name), last_name:leaf(patient?.last_name), date_of_birth:leaf(patient?.dob), sex:patient?.sex==='M'?'9919003':patient?.sex==='F'?'9919001':undefined, race:[]};
 for (const [tag,path] of Object.entries(NATIONAL_BINDINGS)) if (snapshot.national?.[tag] !== undefined) {
  const value=snapshot.national[tag];
  const repeated=['eSituation.12','eArrest.12','eInjury.01','eInjury.03','eInjury.04'].includes(tag);
  setPath(data,path,repeated?[value]:value);
 }
 const values=(Array.isArray(trip.vitals_json)?trip.vitals_json:[]) as Record<string,unknown>[];
 data.vitals=values.map((v,i)=>({datetime:iso(v.timestamp ?? v.time), sbp:leaf(v.bp_systolic), dbp:leaf(v.bp_diastolic), heart_rate:leaf(v.pulse), spo2:leaf(v.spo2), respiratory_rate:leaf(v.respiratory_rate), glucose:leaf(v.blood_glucose), pain_score:leaf(v.pain_scale), temperature:leaf(v.temperature), temperature_method:snapshot.national?.[`eVitals.25:${String(v.id ?? i)}`],correlationId:String(v.id ?? `vital-${i}`)}));
 const record=data as unknown as EmsRecordData;
 record.response.vehicle_number=formatGaUnitVid(record.response.vehicle_number as string) ?? undefined;
 const crew=context.crew.map((m)=>({id:m.id, license:formatGaLicense(typeof snapshot.national?.[`eCrew.01:${m.id}`]==='string'?snapshot.national[`eCrew.01:${m.id}`] as string:m.license) ?? undefined, level:GA_LEVELS[m.cert_level ?? ''], roles:[m.id===trip.attending_medic_id ? '2403013' : '2403003']}));
 const completedBy=snapshot.national?.['eOther.08'];
 const input: GaExportInput={record, agency:{state_unique_id:context.stateUniqueId ?? '', agency_number:context.agencyNumber ?? '', state_code:context.agencyState ?? ''}, software:{name:'PodDispatch',version:'1.0'}, pcrUuid:String(trip.id),customConfiguration:context.customConfiguration,customResults:results,crew,completedBy,narrative:typeof trip.narrative==='string'?trip.narrative:undefined};
 const findings=validateGaSubmission({record,agencyState:context.agencyState,software:{creator:'PodDispatch',...input.software},crew,completedBy,history:{recent_travel:gaCustomAnswer(results,'eHistory.901'),travel_types:results.filter(x=>x.elementId==='eHistory.902').flatMap(x=>x.values ?? []),infectious_exposure:gaCustomAnswer(results,'eHistory.903')},injury:{mechanism:snapshot.national?.['eInjury.02']?[snapshot.national['eInjury.02']]:[]}, temperature:values.map((v,i)=>({value:leaf(v.temperature),method:snapshot.national?.[`eVitals.25:${String(v.id ?? i)}`]}))});
 for(const problem of checkGaCustomResults(results,context.customConfiguration)) findings.push({level:'ERROR',source:'Georgia pre-submit',message:problem,location:null,elements:[],rule_id:'GA.CUSTOM'});
 for (const member of crew) if(!member.license) findings.push({level:'ERROR',source:'Georgia pre-submit',message:'eCrew.01: Georgia crew license is required.',location:'eCrew.01',elements:['eCrew.01'],rule_id:'GA.LICENSE'});
 if(!crew.some(m=>m.roles.includes('2403013') && m.level)) findings.push({level:'ERROR',source:'Georgia pre-submit',message:'eCrew.03: Primary caregiver is required.',location:'eCrew.03',elements:['eCrew.03'],rule_id:'GA.PRIMARY'});
 const fields:GaSectionValues['fields']={...snapshot.national,'eRecord.01':String(trip.id),'eRecord.02':'PodDispatch','eRecord.03':'PodDispatch','eRecord.04':'1.0',
  'eResponse.01':leaf(record.response.agency_number),'eResponse.04':String(trip.id),'eResponse.13':record.response.vehicle_number,'eResponse.14':record.response.call_sign,
  'eResponse.20':leaf(trip.odometer_at_scene),'eResponse.21':leaf(trip.odometer_at_destination),
  'eTimes.03':record.times.unit_notified,'eTimes.05':record.times.unit_en_route,'eTimes.06':record.times.unit_on_scene,'eTimes.07':record.times.at_patient,'eTimes.09':record.times.left_scene,'eTimes.11':record.times.at_destination,'eTimes.13':record.times.back_in_service,
  'ePatient.02':record.patient.last_name,'ePatient.03':record.patient.first_name,'ePatient.17':record.patient.date_of_birth,'ePatient.25':record.patient.sex,'eNarrative.01':leaf(trip.narrative),'eOther.08':completedBy};
 for(const [tag,path] of Object.entries(NATIONAL_BINDINGS)) {
  let value:unknown=record;for(const key of path.split('.'))value=(value as Record<string,unknown>)?.[key];
  if(value!==undefined)fields[tag]=value as EmsValue;
 }
 const mappedCustom=(id:string,correlationId:string):EmsValue|undefined=>{
  const result=results.find(r=>r.elementId===id && r.correlationId===correlationId);
  const config=context.customConfiguration.find(c=>c.id===id);
  return config?.values.find(v=>v.code===result?.values?.[0])?.nemsisCode;
 };
 const groups:NonNullable<GaSectionValues['groups']>={
  'eCrew.CrewGroup':crew.map(m=>({correlationId:m.id,fields:{'eCrew.01':m.license,'eCrew.02':m.level,'eCrew.03':m.roles}})),
  'eVitals.VitalGroup':values.map((v,i)=>{const id=String(v.id??`vital-${i}`);return {correlationId:id,fields:{'eVitals.01':iso(v.timestamp),'eVitals.02':snapshot.national?.[`eVitals.02:${String(v.id??i)}`],'eVitals.06':leaf(v.bp_systolic),'eVitals.07':leaf(v.bp_diastolic),'eVitals.10':leaf(v.pulse),'eVitals.12':leaf(v.spo2),'eVitals.14':leaf(v.respiratory_rate),'eVitals.18':leaf(v.blood_glucose),'eVitals.24':leaf(v.temperature),'eVitals.25':snapshot.national?.[`eVitals.25:${String(v.id??i)}`],'eVitals.27':leaf(v.pain_scale),'eVitals.28':mappedCustom('eVitals.28',id)}};}),
  'eMedications.MedicationGroup':gaMedicationEntries(trip.medications_json).map((m,i)=>{const id=String(m.id??`medication-${i}`);return {correlationId:id,fields:{'eMedications.01':iso(m.time),'eMedications.03':leaf(m.code),'eMedications.05':leaf(m.dose),'eMedications.10':mappedCustom('eMedications.10',id)}};}),
  'eProcedures.ProcedureGroup':gaProcedureEntries(trip.procedures_json).map((p,i)=>{const id=String(p.id??`procedure-${i}`);return {correlationId:id,fields:{'eProcedures.01':iso(p.time),'eProcedures.03':leaf(p.code),'eProcedures.10':mappedCustom('eProcedures.10',id)}};})
 };
 const rendered=renderGaLiveSections({fields,groups});
 input.sectionXml=rendered.xml;
 findings.push(...rendered.findings);
 return {input,findings};
}
