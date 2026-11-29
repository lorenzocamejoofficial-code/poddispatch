import { signUnitPayload } from '../_shared/nemsis/validation/unit-sig.ts';
import { runGaBlockingUnit } from '../_shared/nemsis/ga/blocking-engine.ts';
Deno.serve(async req=>{
 const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 try{
  const text=await req.text();const signature=req.headers.get('x-unit-sig');
  if(!signature||signature!==await signUnitPayload(text))return reply({error:'Unauthorized'},401);
  const body=JSON.parse(text);
  if(typeof body.xml!=='string'||body.xml.length>5_000_000||!['ga-xsd','ga-blocking-p1','ga-blocking-p2','ga-blocking-p3','ga-blocking-p4'].includes(body.unit))return reply({error:'Invalid validation request'},400);
  return reply(await runGaBlockingUnit(body.xml,body.unit));
 }catch{return reply({error:'Georgia validation could not complete'},500);}
});
