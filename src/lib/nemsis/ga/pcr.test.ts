import { describe,it,expect } from 'vitest';
import { readFileSync,writeFileSync,mkdtempSync,rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareGaPcr,gaAssignmentFindings,gaMedicationEntries,gaProcedureEntries,GA_NEMT_IDS, type GaPcrSnapshot } from './pcr';
import { parseGaStateDataset } from './state-dataset';
import { buildGaEmsDataSet } from './exporter';
import { summarize } from '../validation';
const ds=parseGaStateDataset(readFileSync('src/lib/nemsis/states/ga/GA_StateDataSet.xml','utf8'));
const crew=[{id:'00000000-0000-4000-8000-000000000011',cert_level:'EMT-B'},{id:'00000000-0000-4000-8000-000000000012',cert_level:'EMT-P'}];
const context={agencyNumber:'A0001',stateUniqueId:'11261',agencyState:'13',unitNumber:'00012',crew,customConfiguration:ds.customConfiguration};
const snapshot=():GaPcrSnapshot=>({national:{
 'eResponse.05':'2205007','eResponse.07':'2207017','eResponse.23':'2223005',
 'eDispatch.01':'2301071','ePayment.01':'2601009','ePayment.50':'2650001','eArrest.01':'3001001',
 'eSituation.02':'9922001','eSituation.13':'2813009','eScene.19':'30301','eScene.21':'13121',
 'eDisposition.02':'GA0001','eDisposition.21':'4221021','eDisposition.19':'4219011',
 'eDisposition.27':'4227001','eDisposition.28':'4228001','eDisposition.29':'4229001','eDisposition.30':'4230001','eDisposition.32':'4232001',
 'eOther.08':'E001234',[`eCrew.01:${crew[0].id}`]:'E1234',[`eCrew.01:${crew[1].id}`]:'P42'
 },customResults:[{elementId:'eHistory.901',pn:'8801019'},{elementId:'eHistory.903',pn:'8801019'}]});
const row=()=>({id:'00000000-0000-4000-8000-000000000001',attending_medic_id:crew[0].id,ga_nemsis_json:snapshot(),
 dispatch_time:'2026-01-02T08:00:00-05:00',unit_enroute_time:'2026-01-02T08:05:00-05:00',at_scene_time:'2026-01-02T08:20:00-05:00',patient_contact_time:'2026-01-02T08:22:00-05:00',left_scene_time:'2026-01-02T08:25:00-05:00',arrived_dropoff_at:'2026-01-02T09:00:00-05:00',in_service_time:'2026-01-02T09:30:00-05:00',odometer_at_scene:0,odometer_at_destination:12,
 vitals_json:[],medications_json:{none_administered:true,entries:[]},procedures_json:{performed:['None performed']},narrative:'Synthetic transport'});
const patient={first_name:'Synthetic',last_name:'Test',dob:'1956-01-01',sex:'M'};
const prepare=(r:Record<string,unknown>=row())=>prepareGaPcr(r,patient,context);
const elements=(r:Record<string,unknown>)=>prepare(r).findings.flatMap(f=>f.elements);
describe('Georgia live PCR capture',()=>{
 it('uses all requested custom IDs from the state file, not a transcribed value set',()=>{expect(GA_NEMT_IDS).toHaveLength(29);for(const id of GA_NEMT_IDS)expect(ds.customConfiguration.some(c=>c.id===id)).toBe(true);});
 it('complete synthetic non-emergency PCR passes pre-check and finalizes',()=>{const p=prepare();expect(p.findings).toEqual([]);expect(summarize('EMS',p.findings,[]).can_finalize).toBe(true);});
 it('emits live XML valid against vendored 3.5.0 XSD',()=>{
  const p=prepare();const xml=buildGaEmsDataSet(p.input);const dir=mkdtempSync(join(tmpdir(),'ga-live-'));
  try{const path=join(dir,'pcr.xml');writeFileSync(path,xml);execFileSync('xmllint',['--noout','--schema','tests/nemsis/xsd-3.5.0/EMSDataSet_v3.xsd',path],{stdio:'pipe'});}finally{rmSync(dir,{recursive:true,force:true});}
  expect(xml).toContain('<eResponse.20>0</eResponse.20>');expect(xml).toContain('<eResponse.21>12</eResponse.21>');
  expect(xml).toContain('<eCrew.01>E001234</eCrew.01>');expect(xml).toContain('<eCrew.01>P000042</eCrew.01>');
  expect(xml).toContain('<eCustomResults.02>eHistory.901</eCustomResults.02>');expect(xml).not.toContain('ePatient.23');
 });
 it('missing travel screening blocks; it is never auto-filled negative',()=>{const r=row();r.ga_nemsis_json.customResults=r.ga_nemsis_json.customResults?.filter(x=>x.elementId!=='eHistory.901');expect(elements(r)).toContain('eHistory.901');expect(prepare(r).input.customResults?.some(x=>x.elementId==='eHistory.901')).toBe(false);});
 it('missing infectious exposure blocks',()=>{const r=row();r.ga_nemsis_json.customResults=r.ga_nemsis_json.customResults?.filter(x=>x.elementId!=='eHistory.903');expect(elements(r)).toContain('eHistory.903');});
 it('Travel Yes is state value 9922005 and requires travel type',()=>{const r=row();r.ga_nemsis_json.customResults=[{elementId:'eHistory.901',values:['9922005']},{elementId:'eHistory.903',pn:'8801019'}];expect(elements(r)).toContain('eHistory.902');});
 it('cardiac arrest must be answered explicitly',()=>{const r=row();delete r.ga_nemsis_json.national?.['eArrest.01'];expect(elements(r)).toContain('eArrest.01');});
 it('odometer 0 is valid and missing on-scene odometer blocks',()=>{expect(elements(row())).not.toContain('eResponse.20');const r={...row(),odometer_at_scene:null};expect(elements(r)).toContain('eResponse.20');});
 it('missing destination odometer blocks',()=>{expect(elements({...row(),odometer_at_destination:null})).toContain('eResponse.21');});
 it('temperature method is required only when recorded, and uses the same correlated vital in export',()=>{
  const r={...row(),vitals_json:[{id:'v1',timestamp:'2026-01-02T08:23:00-05:00',temperature:37,pulse:70,blood_glucose:90,pain_scale:2}]};
  expect(elements(r)).toContain('eVitals.25');r.ga_nemsis_json.national={...r.ga_nemsis_json.national,'eVitals.25:v1':'3325001'};
  expect(elements(r)).not.toContain('eVitals.25');const xml=buildGaEmsDataSet(prepare(r).input);expect(xml).toContain('CorrelationID="v1"');expect(xml).toContain('<eVitals.24>37</eVitals.24><eVitals.25>3325001</eVitals.25>');expect(xml).toContain('<eVitals.10>70</eVitals.10>');
 });
 it('payment method without CMS service level blocks',()=>{const r=row();delete r.ga_nemsis_json.national?.['ePayment.50'];expect(elements(r)).toContain('ePayment.50');});
 it('CMS service level without primary payment method blocks',()=>{const r=row();delete r.ga_nemsis_json.national?.['ePayment.01'];expect(elements(r)).toContain('ePayment.01');});
 it('unknown or off-list custom answers produce no patient values in findings',()=>{const r=row();r.ga_nemsis_json.customResults?.push({elementId:'PRIVATE-PATIENT-NAME',values:['PRIVATE-PATIENT-VALUE']},{elementId:'eHistory.901',pn:'PRIVATE-PATIENT-PN'});const text=JSON.stringify(prepare(r).findings);expect(text).not.toContain('PRIVATE-PATIENT');expect(text).toContain('eCustomResults.02');});
 it('maps state dispatch custom code to its national counterpart and retains custom result',()=>{const r=row();delete r.ga_nemsis_json.national?.['eDispatch.01'];const c=ds.customConfiguration.find(x=>x.id==='eDispatch.01');const v=c?.values.find(x=>x.nemsisCode);if(!v)throw Error('fixture mapping missing');r.ga_nemsis_json.customResults?.push({elementId:'eDispatch.01',values:[v.code]});const p=prepare(r);expect(p.input.record.dispatch.complaint).toBe(v.nemsisCode);expect(p.input.customResults?.some(x=>x.values?.includes(v.code))).toBe(true);});
 it('normalizes medication object and procedure object shapes without inventing entries',()=>{expect(gaMedicationEntries({entries:[{id:'m1'}]})).toEqual([{id:'m1'}]);expect(gaMedicationEntries({none_administered:true})).toEqual([]);expect(gaProcedureEntries({performed:['None performed','Wound care and hemorrhage control']})).toHaveLength(1);expect(gaProcedureEntries({performed:['Wound care and hemorrhage control']})[0].id).toBe(gaProcedureEntries({performed:['CPR in progress','Wound care and hemorrhage control']})[1].id);});
 it('keeps repeated medication/procedure role answers correlated to the correct entry',()=>{
  const r={...row(),medications_json:{entries:[{id:'m1',code:'1191',dose:'1',time:'2026-01-02T08:24:00-05:00'}]},procedures_json:{performed:['Wound care and hemorrhage control']}};
  const pid=String(gaProcedureEntries(r.procedures_json)[0].id);
  for(const [id,cid] of [['eMedications.10','m1'],['eProcedures.10',pid]]){const code=ds.customConfiguration.find(c=>c.id===id)?.values.find(v=>v.nemsisCode)?.code;if(!code)throw Error('role mapping missing');r.ga_nemsis_json.customResults?.push({elementId:id,correlationId:cid,values:[code]});}
  const xml=buildGaEmsDataSet(prepare(r).input);expect(xml).toContain('<eCustomResults.03>m1</eCustomResults.03>');expect(xml).toContain(`<eCustomResults.03>${pid}</eCustomResults.03>`);expect(xml).toContain('<eMedications.10>');expect(xml).toContain('<eProcedures.10>');
 });
});
describe('Georgia assignment checks',()=>{
 it('ground transport requires at least two crew',()=>expect(gaAssignmentFindings([crew[0]]).length).toBeGreaterThan(0));
 it('EMR/EMT-R may not be primary caregiver',()=>expect(gaAssignmentFindings([{...crew[0],cert_level:'EMR'},crew[1]]).length).toBeGreaterThan(0));
 it('two EMRs are blocked',()=>expect(gaAssignmentFindings(crew.map(m=>({...m,cert_level:'EMR'}))).length).toBeGreaterThan(0));
 it('EMT primary plus EMR second is accepted',()=>expect(gaAssignmentFindings([crew[0],{...crew[1],cert_level:'EMR'}])).toEqual([]));
 it('uncoded primary level is blocked',()=>expect(gaAssignmentFindings([{...crew[0],cert_level:null},crew[1]]).length).toBeGreaterThan(0));
});
