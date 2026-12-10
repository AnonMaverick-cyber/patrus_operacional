import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import type { Actor } from '../access';
import { db, transaction } from '../db';
import { audit } from '../ledger';
import { ensure, parse, uuid } from '../validation';
import { paging } from './deadlines';
import { normalizeSchedulingCnpj } from './scheduling-clients-cnpj';

const status = z.enum(['ACTIVE','INACTIVE','SUSPENDED']);
const shortText = z.string().trim().max(250);
const fields = z.object({
  cnpj_normalized:z.string(), legal_name:shortText.min(1), trade_name:shortText, client_code:shortText,
  economic_group:shortText, unit:shortText, notes:z.string().trim().max(4000), status,
}).strict();
const create = fields.partial({trade_name:true,client_code:true,economic_group:true,unit:true,notes:true,status:true});
const edit = fields.partial().extend({version:z.number().int().positive()});
type Client = z.infer<typeof fields> & {id:string;branch_id:string;cnpj_display:string;version:number;origin:string};

function matching(branch:string, query:Record<string,unknown>) {
  const input = parse(z.object({q:z.string().trim().max(150).default(''),status:status.optional()}),query);
  const key = input.q.replace(/[./-]/g,'').toUpperCase();
  return Prisma.sql`WHERE branch_id=${branch}::uuid
    ${input.status ? Prisma.sql`AND status=${input.status}` : Prisma.empty}
    AND (strpos(lower(concat_ws(' ',legal_name,trade_name,client_code,economic_group,unit)),lower(${input.q}))>0
      OR (${key}<>'' AND strpos(cnpj_normalized,${key})>0))`;
}

export async function listClients(branch:string, query:Record<string,unknown>) {
  const {page,pageSize} = paging(query);
  const where = matching(branch,query);
  const [items,[count]] = await Promise.all([
    db.$queryRaw<Client[]>`SELECT * FROM ssa_scheduling_clients ${where} ORDER BY legal_name,id LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}`,
    db.$queryRaw<{total:number}[]>`SELECT count(*)::int total FROM ssa_scheduling_clients ${where}`,
  ]);
  return {items,total:count.total,page,pageSize};
}

export async function clientDetails(branch:string,id:string,query:Record<string,unknown>) {
  parse(uuid,id);
  const {page,pageSize} = paging(query);
  const [[client],items] = await Promise.all([
    db.$queryRaw<(Client & {recipient_procedure:unknown})[]>`SELECT c.*,
      CASE WHEN p.id IS NOT NULL THEN jsonb_build_object('id',p.id,'name',p.name,'procedure',p.procedure,
      'schedulingRequired',p.scheduling_required,'sourceFile',p.source_file,'agenda',p.agenda_source) END AS recipient_procedure
      FROM ssa_scheduling_clients c LEFT JOIN ssa_customer_procedures p ON (p.branch_id,p.cnpj)=(c.branch_id,c.cnpj_normalized)
      WHERE c.branch_id=${branch}::uuid AND c.id=${id}::uuid`,
    db.$queryRaw`SELECT h.version,h.before_data,h.after_data,h.changed_at,u.name AS actor,b.filename,h.batch_id
      FROM ssa_scheduling_clients_history h JOIN users u ON u.id=h.actor_id
      LEFT JOIN ssa_scheduling_clients_imports b ON b.id=h.batch_id AND b.branch_id=h.branch_id
      WHERE h.branch_id=${branch}::uuid AND h.client_id=${id}::uuid ORDER BY h.version DESC LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}`,
  ]);
  if (!client) throw new NotFoundException('Cliente não encontrado.');
  return {client,history:{items,page,pageSize,total:client.version}};
}

export async function restoreClient(actor:Actor,id:string,input:unknown) {
  parse(uuid,id);
  const request=parse(z.strictObject({version:z.number().int().positive(),sourceVersion:z.number().int().positive()}),input);
  ensure(request.sourceVersion<request.version,'Selecione uma versão anterior.');
  const [snapshot]=await db.$queryRaw<{after_data:Client}[]>`SELECT after_data FROM ssa_scheduling_clients_history
    WHERE branch_id=${actor.branchId}::uuid AND client_id=${id}::uuid AND version=${request.sourceVersion}`;
  if(!snapshot)throw new NotFoundException('Versão não encontrada.');
  const changes=Object.fromEntries(Object.keys(fields.shape).map(key=>[key,snapshot.after_data[key as keyof Client]]));
  return writeClient(actor,{...changes,version:request.version},id,request.sourceVersion);
}

export async function writeClient(actor:Actor,input:unknown,id?:string,restoredFrom?:number) {
  if (id) parse(uuid,id);
  const payload = id ? parse(edit,input) : parse(create,input);
  try {
    return await transaction(async tx=>{
      let previous:Client | undefined;
      if (id) {
        [previous] = await tx.$queryRaw<Client[]>`SELECT * FROM ssa_scheduling_clients WHERE branch_id=${actor.branchId}::uuid AND id=${id}::uuid FOR UPDATE`;
        if (!previous) throw new NotFoundException('Cliente não encontrado.');
        if (!('version' in payload) || previous.version!==payload.version) throw new ConflictException('Ficha alterada. Reabra o cadastro para revisar.');
      }
      const value = {...{trade_name:'',client_code:'',economic_group:'',unit:'',notes:'',status:'ACTIVE'},...previous,...payload};
      const cnpj = normalizeSchedulingCnpj(value.cnpj_normalized);
      ensure(cnpj,'CNPJ inválido. Confira o formato e os dígitos verificadores.');
      if (previous && Object.entries({...payload,cnpj_normalized:cnpj}).every(([k,v])=>previous![k as keyof Client]===v)) return previous;
      const [result] = id ? await tx.$queryRaw<Client[]>`UPDATE ssa_scheduling_clients SET
        cnpj_normalized=${cnpj},legal_name=${value.legal_name},trade_name=${value.trade_name},client_code=${value.client_code},
        economic_group=${value.economic_group},unit=${value.unit},notes=${value.notes},status=${value.status},last_batch_id=NULL,
        updated_by=${actor.id}::uuid,version=version+1,updated_at=clock_timestamp() WHERE id=${id}::uuid AND branch_id=${actor.branchId}::uuid RETURNING *`
      : await tx.$queryRaw<Client[]>`INSERT INTO ssa_scheduling_clients(branch_id,cnpj_normalized,legal_name,trade_name,client_code,economic_group,unit,notes,status,origin,updated_by)
        VALUES(${actor.branchId}::uuid,${cnpj},${value.legal_name},${value.trade_name},${value.client_code},${value.economic_group},${value.unit},${value.notes},${value.status},'MANUAL',${actor.id}::uuid) RETURNING *`;
      if(restoredFrom) await audit(tx,actor,'RESTORE','scheduling-clients',result.id,{restoredFrom,version:result.version});
      return result;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.meta?.code==='23505') throw new ConflictException('CNPJ já cadastrado nesta filial.');
    throw e;
  }
}

export async function exportClients(actor:Actor,query:Record<string,unknown>) {
  const where = matching(actor.branchId,query);
  const rows = await db.$queryRaw<Record<string,string>[]>`SELECT cnpj_display AS "CNPJ",legal_name AS "Razão", trade_name AS "Nome fantasia",
    client_code AS "Código",economic_group AS "Grupo econômico",unit AS "Unidade",notes AS "Observações",
    CASE status WHEN 'ACTIVE' THEN 'Ativo' WHEN 'INACTIVE' THEN 'Inativo' ELSE 'Suspenso' END AS "Situação"
    FROM ssa_scheduling_clients ${where} ORDER BY legal_name,id`;
  const XLS = await import('@e965/xlsx');
  const book = XLS.utils.book_new();
  XLS.utils.book_append_sheet(book,XLS.utils.json_to_sheet(rows,{header:['CNPJ','Razão','Nome fantasia','Código','Grupo econômico','Unidade','Observações','Situação']}),'Cadastro');
  const buffer = XLS.write(book,{bookType:'xlsx',type:'buffer'}) as Buffer;
  await transaction(tx=>audit(tx,actor,'EXPORT','operational',actor.branchId,{source:'scheduling-clients',count:rows.length}));
  return buffer;
}
