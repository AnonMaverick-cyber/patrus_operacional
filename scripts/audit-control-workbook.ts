import * as XLS from '@e965/xlsx';
import {readLogistics,columns} from '../apps/api/src/ssa/import-reader';
import {logisticsLayout} from '../apps/api/src/ssa/import-layout';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {headers} from '../apps/api/src/ssa/import-reader';
import path from 'node:path';

async function main(){
 const file=process.argv[2]||path.join(__dirname,'../.local/fixtures/benner/GESTÃO DE VIAGENS (1).xlsx');
 const bytes=await readFile(file),book=XLS.read(bytes,{type:'buffer',cellFormula:true}),archive=await require('unzipper').Open.file(file);
 const raw=XLS.utils.sheet_to_json<unknown[]>(book.Sheets['RELATÓRIO BENNER'],{header:1,defval:null});
 const layout=logisticsLayout(raw[0],headers,columns),kinds:Record<string,number>={},types:Record<string,number>={},trips=new Set<string>(),composites=new Set<string>();
 const reference='2026-11-24',deadline={original:{overdue:0,today:0,tomorrow:0,future:0,none:0},updated:{overdue:0,today:0,tomorrow:0,future:0,none:0}};
 let documents=0,volumes=0,withoutTrip=0,changed=0;
 for await(const line of readLogistics(file,'xlsx')){
  kinds[line.kind]=(kinds[line.kind]||0)+1;if(!line.entry)continue;
  const {data:d,composite_key:key}=line.entry;documents++;volumes+=Number(d.AI||0);types[String(d.G)]=(types[String(d.G)]||0)+1;composites.add(key);
  if(d.BB)trips.add(String(d.BB));else withoutTrip++;
  if(d.W&&d.X&&String(d.W).slice(0,10)!==String(d.X).slice(0,10))changed++;
  for(const [mode,date] of [['original',d.W],['updated',d.X||d.W]] as const){const day=date?String(date).slice(0,10):null;const bucket=!day?'none':day<reference?'overdue':day===reference?'today':day==='2026-11-25'?'tomorrow':'future';deadline[mode][bucket]++;}
 }
 const sheetMetadata=book.SheetNames.map((name,i)=>({name,hidden:book.Workbook?.Sheets?.[i]?.Hidden||0,range:book.Sheets[name]['!ref']}));
 const dictionary=raw[0].map((label,i)=>({sourceColumn:XLS.utils.encode_col(i),label,canonical:columns.find(c=>layout.map.get(c)===i)||null,authority:i<9?'auxiliary_evidence':'Benner',note:i<9?'Preservado como evidência. Cálculos operacionais executados pelo backend.':'Campo original preservado.'}));
 const result={file:path.basename(file),sha256:createHash('sha256').update(bytes).digest('hex'),reference,sheets:sheetMetadata,hidden:sheetMetadata.filter(s=>s.hidden).length,pivotTables:archive.files.filter((f:any)=>/^xl\/pivotTables\/pivotTable\d+\.xml$/.test(f.path)).length,pivotCaches:archive.files.filter((f:any)=>/^xl\/pivotCache\/pivotCacheDefinition\d+\.xml$/.test(f.path)).length,columns:raw[0].length,documents,volumes,types,trips:trips.size,withoutTrip,changed,kinds,unique:composites.size,deadline,dictionary,referenceMismatch:{documents:{requested:11811,observed:documents},volumes:{requested:70365,observed:volumes}}};
 await mkdir('.local',{recursive:true});await writeFile('.local/control-workbook-audit.json',JSON.stringify(result,null,2));
 console.log(JSON.stringify({...result,sheets:result.sheets.map(s=>s.name),dictionary:undefined}));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
