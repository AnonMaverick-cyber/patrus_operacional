import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { type Actor } from '../access';
import { config } from '../config';
import { db, transaction } from '../db';
import { ensure, parse, uuid } from '../validation';
import { paging } from './deadlines';
import { readXlsx } from './import-xlsx';
import { normalizeSchedulingCnpj } from './scheduling-clients-cnpj';

type Candidate = { line: number; raw: string; cnpj: string | null; name: string; issue: string; ignored: boolean };
type PreviewRow = Candidate & { kind: 'new'|'conflict'|'same'|'duplicate'|'invalid'|'ignored'; previous: string|null; version: number|null; clientId: string|null };
const fold = (v: unknown) => String(v ?? '').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
const maxRows = 20000;
export const schedulingUploadLimit = 16 * 1024 * 1024;

export async function parseClientRows(source: AsyncIterable<{row:number;cells:unknown[]}> | Iterable<{row:number;cells:unknown[]}>) {
  const rows: Candidate[] = [];
  let columns: number[] | undefined;
  let lastLine = 0;
  for await (const {row, cells} of source) {
    ensure(Number.isSafeInteger(row) && row > lastLine && row <= 1048576, 'Numeração de linhas inválida.');
    lastLine = row;
    if (!cells.some(v=>v != null && String(v).trim())) continue;
    if (!columns) {
      const headers = cells.map(fold);
      columns = [['CNPJ'],['RAZAO','RAZAO SOCIAL'],['AGENDADO']].map(aliases=>{
        const indices = headers.flatMap((h,i)=>aliases.includes(h)?[i]:[]);
        ensure(indices.length===1,'Confira o cabeçalho da base: CNPJ, Razão e AGENDADO.');
        return indices[0];
      });
      continue;
    }
    ensure(rows.length < maxRows, 'Limite de 20 mil linhas por lote.');
    const [key,company,marker] = columns.map(i=>cells[i]);
    const cnpj = normalizeSchedulingCnpj(key);
    const raw = String(key ?? '').trim().slice(0,100);
    const name = String(company ?? '').trim();
    const flag = fold(marker);
    const ignored = flag === 'NAO' || flag === '';
    let issue = '';
    if (ignored) issue = 'Sem marcação SIM.';
    else if (flag !== 'SIM') issue = 'Marcação AGENDADO desconhecida.';
    else if (!cnpj) issue = 'CNPJ inválido. Confira o texto e os dígitos verificadores.';
    else if (typeof company !== 'string' || !name || name.length>250) issue = 'Razão social ausente ou excede 250 caracteres.';
    rows.push({line:row,raw,cnpj,name:name.slice(0,250),issue,ignored});
  }
  ensure(columns && rows.length,'Base de clientes vazia.');
  return rows;
}

export async function readClientWorkbook(file?: Express.Multer.File) {
  ensure(file?.buffer?.length && /\.xlsx$/i.test(file.originalname) && file.buffer.length <= schedulingUploadLimit
    && file.buffer.subarray(0,4).equals(Buffer.from('504b0304','hex')), 'Selecione um arquivo XLSX válido de até 16 MB.');
  if (config.scanner) {
    const directory = await mkdtemp(path.join(tmpdir(),'scheduling-clients-'));
    const target = path.join(directory,'clientes.xlsx');
    try {
      await writeFile(target,file.buffer,{flag:'wx',mode:0o600});
      await promisify(execFile)(config.scanner.executable,[...config.scanner.args,target],{windowsHide:true,timeout:30000});
    } catch { throw new BadRequestException('O verificador corporativo não aprovou o arquivo.'); }
    finally { await rm(directory,{recursive:true,force:true}); }
  }
  try { return await parseClientRows(readXlsx(file.buffer,'Clientes',128 * 1024 * 1024)); }
  catch (e) {
    if (e instanceof BadRequestException) throw e;
    throw new BadRequestException('Não foi possível ler a planilha de clientes.');
  }
}

export async function previewClients(actor: Actor, filename: string, candidates: Candidate[]) {
  const counts = new Map<string,number>();
  for (const row of candidates) if (row.cnpj && !row.ignored) counts.set(row.cnpj,(counts.get(row.cnpj)??0)+1);
  const existing = await db.$queryRaw<{id:string;cnpj_normalized:string;legal_name:string;version:number}[]>`
    SELECT id,cnpj_normalized,legal_name,version FROM ssa_scheduling_clients WHERE branch_id=${actor.branchId}::uuid
    AND cnpj_normalized = ANY(${[...counts.keys()]}::text[])`;
  const byCnpj = new Map(existing.map(c=>[c.cnpj_normalized,c]));
  const rows: PreviewRow[] = candidates.map(row=>{
    const old = row.cnpj && byCnpj.get(row.cnpj) || null;
    const duplicate = row.cnpj && (counts.get(row.cnpj)??0)>1;
    const kind = row.ignored?'ignored':row.issue?'invalid':duplicate?'duplicate':!old?'new':old.legal_name===row.name?'same':'conflict';
    return {...row,kind,issue:kind==='duplicate'?'CNPJ repetido no lote.':row.issue,previous:old?.legal_name??null,clientId:old?.id??null,version:old?.version??null};
  });
  const [batch] = await db.$queryRaw<{id:string}[]>`INSERT INTO ssa_scheduling_clients_imports(branch_id,actor_id,filename,rows)
    VALUES(${actor.branchId}::uuid,${actor.id}::uuid,${path.basename(filename).slice(0,250)},${JSON.stringify(rows)}::jsonb) RETURNING id`;
  return batch;
}

export async function clientBatch(actor: Actor,id:string,query:Record<string,unknown>={}) {
  parse(uuid,id);
  const {page,pageSize} = paging(query);
  const [batch] = await db.$queryRaw<{id:string;filename:string;applied_at:Date|null;selected:number[]|null;total:number;items:PreviewRow[]}[]>`
    SELECT id,filename,applied_at,selected,jsonb_array_length(rows) AS total,
      coalesce((SELECT jsonb_agg(value ORDER BY ord) FROM jsonb_array_elements(rows) WITH ORDINALITY AS r(value,ord)
        WHERE ord > ${(page-1)*pageSize} AND ord <= ${page*pageSize}),'[]'::jsonb) AS items
    FROM ssa_scheduling_clients_imports WHERE branch_id=${actor.branchId}::uuid AND actor_id=${actor.id}::uuid AND id=${id}::uuid`;
  if (!batch) throw new NotFoundException('Lote não encontrado.');
  return {...batch,page,pageSize};
}

export async function applyClients(actor: Actor, id:string, input:unknown) {
  parse(uuid,id);
  const {lines} = parse(z.object({lines:z.array(z.number().int().positive().max(1048576)).min(1).max(maxRows)}).strict(),input);
  const selected = new Set(lines);
  ensure(selected.size===lines.length,'Seleção contém linhas repetidas.');
  const sorted = [...selected].sort((a,b)=>a-b);
  return transaction(async tx=>{
    const [batch] = await tx.$queryRaw<{rows:PreviewRow[];selected:number[]|null;applied_at:Date|null}[]>`
      SELECT rows,selected,applied_at FROM ssa_scheduling_clients_imports WHERE branch_id=${actor.branchId}::uuid AND actor_id=${actor.id}::uuid AND id=${id}::uuid FOR UPDATE`;
    if (!batch) throw new NotFoundException('Lote não encontrado.');
    if (batch.applied_at) {
      if (JSON.stringify(batch.selected)!==JSON.stringify(sorted)) throw new ConflictException('Lote já confirmado com outra seleção.');
      return {applied:sorted.length};
    }
    const chosen = batch.rows.filter(r=>selected.has(r.line));
    ensure(chosen.length===lines.length && chosen.every(r=>r.kind==='new'||r.kind==='conflict'),'Selecione apenas linhas novas ou divergências revisadas.');
    const fresh = chosen.filter(r=>r.kind==='new');
    const edits = chosen.filter(r=>r.kind==='conflict');
    const created = await tx.$executeRaw`INSERT INTO ssa_scheduling_clients(branch_id,cnpj_normalized,legal_name,origin,last_batch_id,updated_by)
      SELECT ${actor.branchId}::uuid,cnpj,name,'IMPORT',${id}::uuid,${actor.id}::uuid FROM jsonb_to_recordset(${JSON.stringify(fresh)}::jsonb) r(cnpj text,name text)
      ON CONFLICT(branch_id,cnpj_normalized) DO NOTHING`;
    const updated = await tx.$executeRaw`UPDATE ssa_scheduling_clients c SET legal_name=r.name,version=c.version+1,
      updated_at=clock_timestamp(),updated_by=${actor.id}::uuid,last_batch_id=${id}::uuid
      FROM jsonb_to_recordset(${JSON.stringify(edits)}::jsonb) r("clientId" uuid,cnpj text,name text,version integer)
      WHERE c.branch_id=${actor.branchId}::uuid AND c.id=r."clientId" AND c.cnpj_normalized=r.cnpj AND c.version=r.version`;
    if (created+updated!==chosen.length) throw new ConflictException('Cadastro alterado desde a prévia. Gere uma nova prévia.');
    await tx.$executeRaw`UPDATE ssa_scheduling_clients_imports SET selected=${sorted}::integer[],applied_at=clock_timestamp() WHERE id=${id}::uuid`;
    return {applied:chosen.length};
  });
}
