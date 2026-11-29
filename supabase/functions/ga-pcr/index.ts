/** Georgia-only pre-submit check and queued XML; no external submission endpoint. */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { prepareGaPcr } from '../_shared/nemsis/ga/pcr.ts';
import { buildGaEmsDataSet } from '../_shared/nemsis/ga/exporter.ts';
import { summarize } from '../_shared/nemsis/ga/validation.ts';
import config from '../_shared/nemsis/ga/custom-configuration.json' with { type: 'json' };
import { signUnitPayload } from '../_shared/nemsis/validation/unit-sig.ts';
import type { ValidationFinding } from '../_shared/nemsis/ga/validation.ts';
import { importGaDirectory } from '../_shared/nemsis/ga/directory-store.ts';
import { gaDestinationFindings } from '../_shared/nemsis/ga/facility-directory.ts';
import { gaDestinationDiscrepancyFindings,gaValidationScore } from '../_shared/nemsis/ga/warning-results.ts';
import { GA_WARNING_UNIT_IDS } from '../_shared/nemsis/ga/warning-rules.generated.ts';
const BLOCKING_UNITS=['ga-xsd','ga-blocking-p1','ga-blocking-p2','ga-blocking-p3','ga-blocking-p4'];
const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...corsHeaders,'Content-Type':'application/json'}});
const uuid=(v:unknown):v is string=>typeof v==='string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers:corsHeaders});
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 const auth=req.headers.get('Authorization');if(!auth?.startsWith('Bearer '))return reply({error:'Unauthorized'},401);
 try{
  const body=await req.json();if(!uuid(body.trip_id)||!uuid(body.company_id)||!['validate','queue'].includes(body.action))return reply({error:'Invalid request'},400);
  const url=Deno.env.get('SUPABASE_URL');const key=Deno.env.get('SUPABASE_ANON_KEY');const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');if(!url||!key||!service)return reply({error:'Georgia check unavailable'},503);
  const client=createClient(url,key,{global:{headers:{Authorization:auth}}});
  const {data:user,error:authError}=await client.auth.getUser();if(authError||!user.user)return reply({error:'Unauthorized'},401);
  const {data:active,error:scopeError}=await client.rpc('get_my_company_id');if(scopeError||active!==body.company_id)return reply({error:'Forbidden'},403);
  const {data:trip,error:tripError}=await client.from('trip_records').select('*').eq('company_id',body.company_id).eq('id',body.trip_id).maybeSingle();if(tripError||!trip)return reply({error:'PCR unavailable'},404);
  const [{data:settings,error:settingsError},{data:company,error:companyError}]=await Promise.all([
   client.from('company_settings').select('nemsis_export_target').eq('company_id',body.company_id).maybeSingle(),
   client.from('companies').select('state_ems_agency_number,state_ems_license_state').eq('id',body.company_id).maybeSingle()
  ]);
  if(settingsError||companyError||!company)return reply({error:'Company export settings unavailable'},503);
  if(settings?.nemsis_export_target!=='ga-3.5.0')return reply({error:'Company is not configured for Georgia 3.5.0'},409);
  const [{data:patient,error:patientError},{data:truck,error:truckError},{data:assignment,error:crewError}]=await Promise.all([
   trip.patient_id?client.from('patients').select('first_name,last_name,dob,sex').eq('company_id',body.company_id).eq('id',trip.patient_id).maybeSingle():Promise.resolve({data:null,error:null}),
   trip.truck_id?client.from('trucks').select('vehicle_id').eq('company_id',body.company_id).eq('id',trip.truck_id).maybeSingle():Promise.resolve({data:null,error:null}),
   trip.crew_id?client.from('crews').select('member1_id,member2_id,member3_id').eq('company_id',body.company_id).eq('id',trip.crew_id).maybeSingle():Promise.resolve({data:null,error:null})
  ]);
  if(patientError||truckError||crewError)return reply({error:'PCR context unavailable'},503);
  const ids=[assignment?.member1_id,assignment?.member2_id,assignment?.member3_id].filter(Boolean);
  const {data:members,error:membersError}=ids.length?await client.from('profiles').select('id,cert_level').eq('company_id',body.company_id).in('id',ids):{data:[],error:null};
  if(membersError)return reply({error:'Crew context unavailable'},503);
  const prepared=prepareGaPcr(trip,patient,{agencyNumber:company.state_ems_agency_number,stateUniqueId:company.state_ems_agency_number,agencyState:company.state_ems_license_state==='GA'?'13':company.state_ems_license_state,unitNumber:truck?.vehicle_id,crew:members??[],customConfiguration:config});
  let xml:string|undefined;
  const findings:ValidationFinding[]=[...prepared.findings];
  const destinationCode = trip.ga_nemsis_json?.national?.['eDisposition.02'];
  findings.push(...gaDestinationDiscrepancyFindings(destinationCode));
  let warningUnitsComplete=false;
  if (typeof destinationCode === 'string' && destinationCode.trim()) {
   try {
    await importGaDirectory(createClient(url,service),body.company_id,true);
    const {data:facility,error:facilityError}=await client.from('ga_facilities').select('code').eq('company_id',body.company_id).eq('active',true).eq('code',destinationCode).maybeSingle();
    findings.push(...gaDestinationFindings(destinationCode,!!facility,!facilityError));
   } catch { findings.push(...gaDestinationFindings(destinationCode,false,false)); }
  }
  try {
   xml=buildGaEmsDataSet(prepared.input);
   const persistedXml=xml;
   const runUnit=async(unit:string)=>{
    const payload=JSON.stringify({unit,xml:persistedXml});
    const signature=await signUnitPayload(payload);
    const response=await fetch(`${url}/functions/v1/${unit.startsWith('ga-warning-')?'ga-pcr-warning-unit':'ga-pcr-unit'}`,{method:'POST',headers:{'Content-Type':'application/json','x-unit-sig':signature,Authorization:`Bearer ${service}`},body:payload,signal:AbortSignal.timeout(30000)});
    if(!response.ok)throw Error('Georgia unit unavailable');
    return await response.json() as {ok:boolean;findings:ValidationFinding[]};
   };
   // Warning units never gate finalization; a failed warning unit only makes the score unknown.
   const [results,warnings]=await Promise.all([Promise.all(BLOCKING_UNITS.map(runUnit)),Promise.all(GA_WARNING_UNIT_IDS.map(u=>runUnit(u).catch(()=>({ok:false,findings:[] as ValidationFinding[]}))))]);
   findings.push(...warnings.flatMap(r=>r.findings.filter(f=>f.level==='WARNING')));
   warningUnitsComplete=warnings.every(r=>r.ok);
   findings.push(...results.flatMap(r=>r.findings));
   if(results.some(r=>!r.ok))findings.push({level:'ERROR',source:'Georgia validation',message:'PatientCareReport: a Georgia validation step did not complete.',location:null,elements:[],rule_id:'GA.SERVICE'});
  }catch{findings.push({level:'ERROR',source:'Georgia validation',message:'PatientCareReport: Georgia validation could not complete. Finalization remains blocked.',location:null,elements:[],rule_id:'GA.SERVICE'});}
  const result={...summarize('EMS',findings,[{id:'ga-presubmit',source:'Georgia 326-rule Schematron (16 FATAL + 56 ERROR blocking, 254 WARNING) and 3.5.0 XSD',version:'3.5.0.251001CP6_GA260904',enforced:true}]),ga_score:gaValidationScore(findings,warningUnitsComplete)};
  if(body.action==='validate')return reply({result});
  if(!result.can_finalize)return reply({result,error:'Georgia errors must be corrected before queueing'},422);
  if(trip.pcr_status!=='submitted')return reply({error:'PCR must be finalized before queueing'},409);
  if(!xml)return reply({error:'Georgia XML unavailable'},500);
  const admin=createClient(url,service);
  const {data:submission,error:queueError}=await admin.from('nemsis_submissions').insert({company_id:body.company_id,trip_id:trip.id,destination_state:'GA',test_mode:true,status:'queued',payload_xml:xml}).select('id').single();
  if(queueError||!submission)return reply({error:'Georgia XML could not be queued'},500);
  return reply({result,submission_id:submission.id,status:'queued'});
 }catch{return reply({error:'Georgia check could not complete; no external submission was made'},500);}
});
