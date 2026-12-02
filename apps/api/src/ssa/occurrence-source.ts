import { Prisma } from '@prisma/client';
import { db } from '../db';
import { ensure } from '../validation';
import { readXlsx } from './import-xlsx';
import { localDate } from './import-reader';
import { normalizeHeader } from './import-layout';
import { bahiaDay, paging } from './deadlines';

const fields='Filial de Emissão|Número|Pendência|Tipo Documento|Cliente|Filial de Cadastro|Filial Destino|Sit.|Data Inclusão|Usuário Inclusão|Previsão de Conclusão|Usuário Conclusão|Solução|Atraso|Remetente|Destinatário|Gera Pendência|Data Conclusão|Responsável|Numero NF|Pedido NF|Valor Mercadoria|Volumes|Peso Total|Valor Frete|EDI|Observação|Bairro Destino|Municipio Destino|UF Destino|Situação Pendência|Pendência Definida Por|Pendência Definida Em'.split('|');
const dates=new Set([8,10,17,32]);
export async function readOccurrenceSource(file:string){
  const rows:{row_no:number;data:Record<string,unknown>}[]=[];
  let header=false,footer=false;
  try{
    for await(const {cells,row,date1904} of readXlsx(file,'atraso ope')){
      if(!cells.some(v=>v!=null&&v!==''))continue;
      ensure(!footer,'Há registros após o total de pendências.');
      if(!header){
        ensure(fields.every((f,i)=>normalizeHeader(cells[i])===normalizeHeader(f)),'Cabeçalho de pendências incompatível.');
        header=true;continue;
      }
      if(typeof cells[0]==='number' && cells[0]===rows.length && cells[1]===rows.length && cells[3]===0){
        footer=true;continue;
      }
      ensure(typeof cells[0]==='string'&&String(cells[1]??'').trim()&&String(cells[3]??'').trim(),'Identificação ausente na linha de pendência '+row);
      ensure(rows.length<20000,'Limite de 20 mil pendências por relatório.');
      const data=Object.fromEntries(fields.map((key,i)=>{
        const value=cells[i];
        return [key,value==null||value===''?null:dates.has(i)?localDate(value,date1904):value];
      }));
      rows.push({row_no:row,data});
    }
  }catch(error){if(error instanceof Error && error.message==='Aba selecionada não encontrada.')return [];throw error;}
  return rows;
}

export async function occurrenceSource(branch:string,q:any){
  const {page,pageSize}=paging(q);
  const [source]=await db.$queryRaw<{id:string;filename:string;receivedAt:Date}[]>`SELECT id,filename,received_at AS "receivedAt" FROM ssa_occurrence_sources WHERE branch_id=${branch}::uuid ORDER BY received_at DESC,id DESC LIMIT 1`;
  if(!source)return {source:null,rows:[],total:0,page,pageSize};
  const filters: Prisma.Sql[]=[Prisma.sql`source_id=${source.id}::uuid`];
  const state=q.state||'all';
  ensure(['all','open','closed','late','unassigned','noDue'].includes(state),'Filtro de pendências inválido.');
  if(state==='closed')filters.push(Prisma.sql`data->>'Data Conclusão' IS NOT NULL`);
  if(['open','late','unassigned','noDue'].includes(state))filters.push(Prisma.sql`data->>'Data Conclusão' IS NULL`);
  if(state==='late')filters.push(Prisma.sql`left(data->>'Previsão de Conclusão',10)<${bahiaDay()}`);
  if(state==='unassigned')filters.push(Prisma.sql`nullif(trim(data->>'Responsável'),'') IS NULL`);
  if(state==='noDue')filters.push(Prisma.sql`data->>'Previsão de Conclusão' IS NULL`);
  const where=Prisma.join(filters,' AND ');
  const [rows,[count]]=await Promise.all([
    db.$queryRaw<any[]>(Prisma.sql`SELECT row_no AS line,data->>'Número' AS number,data->>'Filial de Emissão' AS issuer,data->>'Pendência' AS reason,data->>'Data Inclusão' AS opened,data->>'Data Conclusão' AS closed,data->>'Previsão de Conclusão' AS due FROM ssa_occurrence_source_rows WHERE ${where} ORDER BY row_no LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}`),
    db.$queryRaw<{total:number}[]>(Prisma.sql`SELECT count(*)::int total FROM ssa_occurrence_source_rows WHERE ${where}`)
  ]);
  return {source,rows,total:count.total,page,pageSize};
}
/** The auxiliary report has no fiscal key or series. Display a link only with an
 * exact issuer, type, document and invoice and a unique persisted candidate. */
export async function documentOccurrenceSource(branch:string,documentId:string){
  return db.$queryRaw<any[]>`WITH latest AS (
    SELECT id,filename,received_at FROM ssa_occurrence_sources WHERE branch_id=${branch}::uuid
    ORDER BY received_at DESC,id DESC LIMIT 1
  ), target AS (
    SELECT id,data FROM logistics_documents WHERE branch_id=${branch}::uuid AND id=${documentId}::uuid
  )
  SELECT r.row_no AS line,r.data->>'Pendência' AS reason,r.data->>'Data Inclusão' AS opened,
    r.data->>'Data Conclusão' AS closed,r.data->>'Previsão de Conclusão' AS due,
    latest.filename,latest.received_at AS "receivedAt"
  FROM latest JOIN ssa_occurrence_source_rows r ON r.source_id=latest.id CROSS JOIN target t
  WHERE r.data->>'Tipo Documento'='CT' AND t.data->>'G'='CT-e'
    AND r.data->>'Número'=t.data->>'E' AND r.data->>'Filial de Emissão'=t.data->>'C'
    AND nullif(trim(r.data->>'Numero NF'),'')=ANY(regexp_split_to_array(t.data->>'AJ', ',[ ]*'))
    AND NOT EXISTS(SELECT 1 FROM logistics_documents other WHERE other.branch_id=${branch}::uuid
      AND other.id<>t.id AND other.data->>'E'=t.data->>'E' AND other.data->>'G'=t.data->>'G'
      AND other.data->>'C'=t.data->>'C'
      AND (nullif(other.data->>'AJ','') IS NULL OR trim(r.data->>'Numero NF')=ANY(regexp_split_to_array(other.data->>'AJ', ',[ ]*'))))
  ORDER BY r.row_no`;
}
