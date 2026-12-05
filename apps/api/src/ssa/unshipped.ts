import * as XLS from '@e965/xlsx';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { ensure } from '../validation';

export const unshippedHeaders = 'Filial Origem|Filial Atual|Status Documento|Número|Serie|Tipo Documento|Data Emissão|Volumes|Peso|Valor Frete|Valor Total|Filial Destino|Municipio Destino|UF Destino|Remetente|Destinatário|Previsão Entrega|Dias Atraso|TPD|Última Ocorrência|Data Baixa Ocorrência|Ultima Transferencia|Rota|Rota Etiqueta|Notas Fiscais|Data de Movimentação|Tomador Serviço'.split('|');
const fields = 'origin_branch current_branch document_status document_number document_series document_type issued_at volume_count weight freight_value total_value destination_branch destination_city destination_state sender_name recipient_name expected_delivery_at source_delay_days source_tpd latest_occurrence occurrence_closed_at last_transfer_at operational_route label_route invoice_numbers last_movement_at service_customer'.split(' ');
export const normalizeUnshippedHeader = (v:unknown) => String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toUpperCase();
const dictionary = new Map(unshippedHeaders.map((label,i)=>[normalizeUnshippedHeader(label),fields[i]]));
const totalsFields = ['volume_count','weight','freight_value','total_value','source_delay_days'];
type Values = Record<string,string|null>;

function convert(field:string, cell:XLS.CellObject|undefined, epoch:boolean):string|null {
  if(!cell || cell.v==null || String(cell.v).trim()==='') return null;
  if(cell.f || cell.t==='e') throw Error('Célula com fórmula ou erro');
  if(field.endsWith('_at')){
    if(cell.t!=='n') throw Error('Data serial esperada');
    const d=XLS.SSF.parse_date_code(Number(cell.v),{date1904:epoch});
    if(!d || (!epoch && Math.floor(Number(cell.v))===60)) throw Error('Data inválida');
    const pad=(n:number)=>String(n).padStart(2,'0');
    return d.y+'-'+pad(d.m)+'-'+pad(d.d)+'T'+pad(d.H)+':'+pad(d.M)+':'+pad(d.S)+'.'+String(Math.floor(d.u*1000)).padStart(3,'0');
  }
  if(totalsFields.includes(field)||field==='source_tpd'){
    const raw=String(cell.v).trim();
    const decimal=new Prisma.Decimal(raw.includes(',')?raw.replace(/\./g,'').replace(',','.'):raw);
    if(!decimal.isFinite() || (['volume_count','source_delay_days'].includes(field)&&!decimal.isInteger()) || (field==='volume_count'&&decimal.isNegative())) throw Error('Valor numérico inválido');
    return decimal.toString();
  }
  if(cell.t==='n'&&/^(document_number|document_series|invoice_numbers)$/.test(field)&&!Number.isSafeInteger(cell.v))throw Error('Identificador impreciso');
  return cell.t==='n' && /^(document_number|document_series|invoice_numbers)$/.test(field) ? String(cell.z&&/^0+$/.test(String(cell.z))?cell.w:cell.v).trim() : String(cell.v).trim();
}

export function inspectUnshipped(buffer:Buffer, aliases:Record<string,string>={}) {
  const mapping=new Map(dictionary);
  for(const [source,target] of Object.entries(aliases)){
    const mapped=dictionary.get(normalizeUnshippedHeader(target));
    ensure(mapped && !dictionary.has(normalizeUnshippedHeader(source)),'Mapeamento alternativo inválido.');
    mapping.set(normalizeUnshippedHeader(source),mapped!);
  }
  ensure(buffer.readUInt16LE(0)===0x4b50,'Arquivo XLSX inválido.');
  const wb=XLS.read(buffer,{type:'buffer',cellNF:true});
  const sheetName=wb.SheetNames.find(name=>normalizeUnshippedHeader(name)==='CONSULTA');
  ensure(sheetName,'Aba Consulta ausente.');
  const sheet=wb.Sheets[sheetName!], range=XLS.utils.decode_range(sheet['!ref']||'A1');
  ensure(range.e.r<200000 && range.e.c<512,'Dimensões da consulta excedem o limite.');
  const cell=(r:number,c:number):XLS.CellObject|undefined=>sheet[XLS.utils.encode_cell({r,c})];
  const lines=Object.keys(sheet).filter(k=>/^[A-Z]+[0-9]+$/.test(k)).map(k=>XLS.utils.decode_cell(k).r);
  const rowNumbers=[...new Set(lines)].sort((a,b)=>a-b);
  const columns=Array.from({length:range.e.c+1},(_,i)=>i);
  const head=rowNumbers.find(r=>columns.filter(c=>mapping.has(normalizeUnshippedHeader(cell(r,c)?.v))).length>=4);
  ensure(head!==undefined,'Cabeçalho da consulta não encontrado.');
  const schema=columns.map(c=>{
    const original=String(cell(head!,c)?.v??'');
    return {original,normalized:normalizeUnshippedHeader(original),field:mapping.get(normalizeUnshippedHeader(original))||null,filled:0,distinct:new Set<string>(),types:new Set<string>()};
  });
  const errors:string[]=[];
  const missing=fields.filter(f=>!schema.some(s=>s.field===f));
  const critical=missing.filter(f=>['origin_branch','document_type','document_series','document_number','document_status',...totalsFields].includes(f));
  if(critical.length)errors.push('Colunas críticas ausentes: '+critical.join(', '));
  const mapped=schema.map(c=>c.field).filter(Boolean);
  if(new Set(mapped).size!==mapped.length)errors.push('Mais de uma coluna associada ao mesmo campo.');
  if(schema.some(s=>!s.original)||new Set(schema.map(s=>s.normalized)).size!==schema.length)errors.push('Cabeçalhos vazios ou duplicados.');
  const rows:{line:number;key:string;values:Values;raw:Record<string,unknown>;rules:string[]}[]=[];
  const keys=new Set<string>(), epoch=!!wb.Workbook?.WBProps?.date1904;
  let footer:Values|null=null,footers=0;
  for(const r of rowNumbers.filter(r=>r>head!)){
    const present=columns.filter(c=>String(cell(r,c)?.v??'').trim()!=='');
    if(!present.length)continue;
    if(present.length>=4&&present.every(c=>normalizeUnshippedHeader(cell(r,c)?.v)===schema[c].normalized))continue;
    const label=normalizeUnshippedHeader(cell(r,present[0])?.v);
    if(/^SUBTOTAL(?:$| )/.test(label)&&!schema.some((s,c)=>s.field==='document_number'&&cell(r,c)?.v)){footers++;continue;}
    if(present.length===1&&/^MEDIA DE DIAS ATRA[ZS]O\s*:/.test(normalizeUnshippedHeader(cell(r,present[0])?.v))){footers++;continue;}
    const values:Values={},raw:Record<string,unknown>=Object.create(null);
    for(const c of present)raw[schema[c].original]=cell(r,c)?.v;
    const statusCol=schema.findIndex(s=>s.field==='document_status');
    const isFooter=statusCol>=0&&/^\d+$/.test(String(cell(r,statusCol)?.v))&&present.every(c=>['document_status','source_tpd',...totalsFields].includes(schema[c].field||''));
    for(const c of columns){
      const s=schema[c],v=cell(r,c);
      if(!isFooter && present.includes(c)){s.filled++;s.distinct.add(String(v?.v));s.types.add(String(v?.t));}
      if(s.field)try{values[s.field]=convert(s.field,v,epoch);}catch{errors.push('Linha '+(r+1)+' · '+s.original+' inválido');values[s.field]=null;}
    }
    if(isFooter){if(footer)errors.push('Totalizador duplicado.');footer=values;footers++;continue;}
    if(footer)errors.push('Dados após totalizador na linha '+(r+1));
    const ids=['origin_branch','document_type','document_series','document_number'].map(k=>normalizeUnshippedHeader(values[k]));
    const key=JSON.stringify(ids);
    if(ids.some(v=>!v)||keys.has(key))errors.push('Chave incompleta ou duplicada na linha '+(r+1));
    keys.add(key);
    const v=values,rules:string[]=[];
    if(Object.hasOwn(v,'latest_occurrence')&&!v.latest_occurrence)rules.push('AUD002');
    if(v.volume_count==='0')rules.push('AUD003');
    if(Object.hasOwn(v,'expected_delivery_at')&&!v.expected_delivery_at)rules.push('AUD004');
    if(v.source_delay_days&&Number(v.source_delay_days)>0)rules.push('AUD005');
    if(normalizeUnshippedHeader(v.operational_route)==='A DEFINIR')rules.push('AUD006');
    if(Object.hasOwn(v,'operational_route')&&!v.operational_route)rules.push('AUD007');
    if(Object.hasOwn(v,'destination_branch')&&!v.destination_branch)rules.push('AUD008');
    if(Object.hasOwn(v,'occurrence_closed_at')&&!v.occurrence_closed_at)rules.push('AUD009');
    if(Object.hasOwn(v,'last_transfer_at')&&!v.last_transfer_at)rules.push('AUD010');
    if(v.last_transfer_at&&v.issued_at&&v.last_transfer_at<v.issued_at)rules.push('AUD011');
    rows.push({line:r+1,key,values,raw,rules});
  }
  if(!rows.length)errors.push('Consulta sem documentos.');
  if(!footer||Number(footer.document_status)!==rows.length)errors.push('Quantidade de documentos não reconciliada.');
  const totals:Record<string,string|null>={};
  for(const f of totalsFields){
    const entries=rows.map(r=>r.values[f]).filter((v):v is string=>v!=null);
    const sum=entries.reduce((a,v)=>a.plus(v),new Prisma.Decimal(0));
    totals[f]=entries.length?sum.toString():null;
    if(!footer||footer[f]==null||!sum.equals(footer[f]))errors.push('Total não reconciliado: '+f);
  }
  const audits:Record<string,number>={};
  for(const r of rows)for(const rule of r.rules)audits[rule]=(audits[rule]||0)+1;
  const report={hash:createHash('sha256').update(buffer).digest('hex'),sheets:wb.SheetNames,sheetName,epoch:epoch?1904:1900,documents:rows.length,footers,totals,audits,errors,missing,
    schema:schema.map(s=>({...s,distinct:s.distinct.size,types:[...s.types],empty:rows.length-s.filled}))};
  return {rows,report};
}
