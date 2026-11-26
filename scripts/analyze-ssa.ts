import * as XLS from '@e965/xlsx';
import {readLogistics} from '../apps/api/src/ssa/import-reader';
import {createHash} from 'node:crypto';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';

async function main(){
 const files=process.argv.slice(2);
 if(!files.length)files.push(path.join(__dirname,'../.local/fixtures/benner/base.xlsx'),path.join(__dirname,'../.local/fixtures/benner/GESTÃO DE VIAGENS (1).xlsx'));
 const result=[];
 for(const file of files){
  const bytes=await readFile(file),book=XLS.read(bytes,{type:'buffer',cellFormula:true});
  const sheets=book.SheetNames.map(name=>{
   const s=book.Sheets[name];let filled=0,formulas=0,errors=0;
   for(const [key,c] of Object.entries(s))if(!key.startsWith('!')){if(c.v!=null)filled++;if(c.f)formulas++;if(c.t==='e')errors++;}
   return {name,range:s['!ref'],filled,formulas,cachedFormulaErrors:errors};
  });
  const kinds:Record<string,number>={},types:Record<string,number>={},branches:Record<string,number>={},statuses:Record<string,number>={};
  const composite=new Set(),fiscal=new Set();let volumes=0,duplicateIdentities=0,duplicateFiscal=0,noDeadline=0;
  let importError:string|null=null;
  try { for await(const r of readLogistics(file,'xlsx')){
   kinds[r.kind]=(kinds[r.kind]||0)+1;if(!r.entry)continue;
   const e=r.entry,d=e.data,type=String(d.G);types[type]=(types[type]||0)+1;
   for(const [counts,value] of [[branches,d.AE],[statuses,d.AD]] as const){const key=String(value);counts[key]=(counts[key]||0)+1;}
   volumes+=Number(d.AI);if(!d.X&&!d.W)noDeadline++;
   if(composite.has(e.composite_key))duplicateIdentities++;composite.add(e.composite_key);
   if(e.access_key){if(fiscal.has(e.access_key))duplicateFiscal++;fiscal.add(e.access_key);}
  }} catch(e){importError=e instanceof Error?e.message:String(e);}
  result.push({file:path.basename(file),sha256:createHash('sha256').update(bytes).digest('hex'),sheets,importError,kinds,types,volumes,noDeadline,uniqueComposite:composite.size,uniqueFiscal:fiscal.size,duplicateIdentities,duplicateFiscal,branches,statuses});
 }
 await mkdir('.local',{recursive:true});
 await writeFile('.local/ssa-workbook-analysis.json',JSON.stringify(result,null,2));
 console.log(JSON.stringify(result,null,2));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
