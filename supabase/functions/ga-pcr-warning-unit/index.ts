/** Georgia 254 WARNING rules only, isolated for size; signed sub-requests from ga-pcr. Never returns record values. */
import SaxonJS from 'npm:saxon-js@2.7.0';
import { signUnitPayload } from '../_shared/nemsis/validation/unit-sig.ts';
import { sanitizeGaWarningResults } from '../_shared/nemsis/ga/warning-results.ts';
import { GA_WARNING_UNITS } from './warning-assets.generated.ts';
const cache=new Map<string,unknown>();
async function decode(b64:string){const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();}
Deno.serve(async req=>{
 const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 let unit='';
 try{
  const text=await req.text();const signature=req.headers.get('x-unit-sig');
  if(!signature||signature!==await signUnitPayload(text))return reply({error:'Unauthorized'},401);
  const body=JSON.parse(text);unit=String(body.unit??'');
  const asset=GA_WARNING_UNITS.find(u=>u.id===unit);
  if(typeof body.xml!=='string'||body.xml.length>5_000_000||!asset)return reply({error:'Invalid validation request'},400);
  if(!cache.has(unit))cache.set(unit,JSON.parse(await decode(asset.sef)));
  const result=SaxonJS.transform({stylesheetInternal:cache.get(unit),sourceText:body.xml,destination:'serialized'},'sync');
  return reply({unit,ok:true,findings:sanitizeGaWarningResults(String(result.principalResult??''))});
 }catch{return reply({unit,ok:false,findings:[]});}
});
