/** Isolated GA 3.5.0 XSD + blocking-only Schematron. Never returns source values. */
import SaxonJS from 'npm:saxon-js@2.7.0';
import { GA_BLOCKING_UNITS,GA_RULE_METADATA,GA_XSD_BUNDLE } from './blocking-assets.generated.ts';
import { XmllintModule,XMLLINT_WASM_GZ_B64 } from '../_shared/nemsis/validation/xmllint-vendor.generated.ts';
import { parseSvrl,type ValidationFinding } from '../_shared/nemsis/ga/validation.ts';
import { sanitizeGaBlockingResults } from '../_shared/nemsis/ga/blocking-results.ts';
async function unzip(b64:string):Promise<Uint8Array>{const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());}
const decode=async(b64:string)=>new TextDecoder().decode(await unzip(b64));
let wasm:Uint8Array|undefined;let xsds:{fileName:string;contents:string}[]|undefined;
const cache=new Map<string,unknown>();
const finding=(message:string,elements:string[]=[],rule_id:string|null=null):ValidationFinding=>({level:'ERROR',source:'Georgia 3.5.0',message,location:elements[0]??null,elements,rule_id});
export async function runGaBlockingUnit(xml:string,unit:string):Promise<{unit:string;ok:boolean;findings:ValidationFinding[]}>{
 try{
  if(unit==='ga-xsd'){
   wasm??=await unzip(XMLLINT_WASM_GZ_B64);xsds??=Object.entries(JSON.parse(await decode(GA_XSD_BUNDLE)) as Record<string,string>).map(([fileName,contents])=>({fileName,contents}));
   const errors:number[]=[];const files=xsds;
   const code:number=await new Promise((resolve,reject)=>{XmllintModule({inputFiles:[{fileName:'record.xml',contents:xml},...files],arguments:['--schema','EMSDataSet_v3.xsd','--noout','record.xml'],wasmBinary:wasm,wasmMemory:new WebAssembly.Memory({initial:256,maximum:1024}),stdout:()=>{},stderr:(b:number)=>errors.push(b),print:()=>{},printErr:()=>{},onExit:resolve}).catch(reject);});
   if(code===0)return {unit,ok:true,findings:[]};
   // libxml2 messages may contain actual values: retain only recognized element names.
   const text=new TextDecoder().decode(Uint8Array.from(errors));
   const elements=[...new Set((text.match(/\b[ed][A-Za-z]+\.\d+\b/g)??[]))];
   return {unit,ok:true,findings:[finding(`${elements.join(', ')||'PatientCareReport'}: Georgia 3.5.0 schema validation failed.`,elements,'GA.XSD')]};
  }
  const asset=GA_BLOCKING_UNITS.find(u=>u.id===unit);if(!asset)throw Error('Unknown unit');
  if(!cache.has(unit))cache.set(unit,JSON.parse(await decode(asset.sef)));
  const result=SaxonJS.transform({stylesheetInternal:cache.get(unit),sourceText:xml,destination:'serialized'},'sync');
  const findings=sanitizeGaBlockingResults(String(result.principalResult??''));
  return {unit,ok:true,findings};
 }catch{return {unit,ok:false,findings:[finding('PatientCareReport: Georgia validation could not complete. Finalization remains blocked.',[],'GA.UNIT')]};}
}
