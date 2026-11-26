import {readLogistics,headers,columns} from '../apps/api/src/ssa/import-reader';
import {readXlsx} from '../apps/api/src/ssa/import-xlsx';
async function main(){
 const groups=new Map<string,any[]>(),invalids=new Map<string,number>();let layout;
 for await(const row of readLogistics(process.argv[2],'xlsx')){
  if(row.layout)layout=row.layout;
  if(row.kind==='invalid')invalids.set(row.reason!,(invalids.get(row.reason!)||0)+1);
  if(row.entry){const group=groups.get(row.entry.composite_key)||[];group.push(row.entry);groups.set(row.entry.composite_key,group);}
 }
 const varying=new Map<string,number>();let identical=0,divergent=0,extraDiffer=0,repeatedInvoice=0,missingInvoice=0;const examples=[];
 for(const group of groups.values())if(group.length>1){
  const differences=columns.filter(c=>new Set(group.map(r=>JSON.stringify(r.data[c]))).size>1);
  if(differences.length)divergent++;else identical++;
  if(new Set(group.map(r=>JSON.stringify(r.source_extra))).size>1)extraDiffer++;
  if(new Set(group.map(r=>String(r.data.AJ)+'/'+JSON.stringify(r.source_extra?.AK))).size<group.length)repeatedInvoice++;
  if(group.some(r=>!r.data.AJ))missingInvoice++;
  for(const c of differences)varying.set(c,(varying.get(c)||0)+1);
  if(examples.length<5)examples.push({rows:group.map(r=>r.row_no),differences,volumes:group.map(r=>r.data.AI),extras:group.map(r=>Object.keys(r.source_extra))});
 }
 const quantities:Record<string,number>={};const missing=[];
 for await(const row of readXlsx(process.argv[2]))if(row.row>1&&(row.cells[34]==null||!Number.isInteger(Number(row.cells[34]))||Number(row.cells[34])<0)){
  const key=JSON.stringify(row.cells[34])??'undefined';quantities[key]=(quantities[key]||0)+1;
  if(missing.length<5)missing.push({row:row.row,volume:row.cells[34],hasInvoice:!!row.cells[35],type:row.cells[6],hasWeight:row.cells[32]!=null,hasFiscal:!!row.cells[60]});
 }
 console.log(JSON.stringify({layout,invalids:Object.fromEntries(invalids),quantities,missing,unique:groups.size,identical,divergent,extraDiffer,repeatedInvoice,missingInvoice,varying:[...varying].map(([column,count])=>({column,label:headers[columns.indexOf(column)],count})),examples},null,2));
}main().catch(e=>{console.error(e.message);process.exitCode=1;});
