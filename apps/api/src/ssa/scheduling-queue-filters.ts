import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import type { Actor } from '../access';
import { ensure, parse } from '../validation';

const text = z.string().trim().min(1).max(250);
const names = z.union([text, z.array(text).min(1).max(1000)]).transform(v => Array.isArray(v) ? v : [v]);
const sorts = ['type', 'number', 'recipient', 'customerName', 'sourceUser', 'unit', 'issuedAt', 'dueAt', 'occurrence'] as const;
const schema = z.strictObject({
  q: z.string().trim().max(250).optional(),
  number: text.optional(), recipient: text.optional(), cnpj: text.optional(), customerName: text.optional(),
  occurrence: text.optional(), note: text.optional(), batchId: z.uuid().optional(),
  clientId: z.uuid().optional(),
  type: z.enum(['CTE', 'RPS', 'OTHER', 'UNKNOWN']).optional(),
  programmed: z.enum(['exclude', 'only', 'all']).default('exclude'),
  sourceUserRule: z.enum(['SIM', 'NAO', 'UNCLASSIFIED']).optional(),
  sourceUser: names.optional(), excludeSourceUser: names.optional(),
  match: z.enum(['identified', 'unidentified', 'invalid', 'missing', 'unregistered', 'ambiguous']).optional(),
  queue: z.enum(['available', 'mine', 'others', 'team', 'completed']).optional(),
  ownerId: z.uuid().optional(), status: text.optional(), unit: text.optional(),
  issuedFrom: z.iso.date().optional(), issuedTo: z.iso.date().optional(),
  dueFrom: z.iso.date().optional(), dueTo: z.iso.date().optional(),
  includeAccessKey: z.enum(['1', '0']).optional(),
  page: z.coerce.number().int().positive().max(2147483647).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  sort: z.enum(sorts).default('type'), direction: z.enum(['asc', 'desc']).default('asc'),
});
export type SchedulingFilters = z.infer<typeof schema>;

export function schedulingFilters(actor: Actor, query: unknown) {
  const f = parse(schema, query);
  ensure(!f.issuedFrom || !f.issuedTo || f.issuedFrom <= f.issuedTo, 'Intervalo de emissão inválido.');
  ensure(!f.dueFrom || !f.dueTo || f.dueFrom <= f.dueTo, 'Intervalo de previsão inválido.');
  if ((f.includeAccessKey === '1' || /^\d{44}$/.test(f.q ?? '')) &&
      !['ADMIN', 'SUPERADMIN', 'SUPERVISOR'].includes(actor.role)) {
    throw new ForbiddenException('Seu perfil não possui permissão para consultar a chave CT-e.');
  }
  return f;
}

const sql = Prisma.sql;
export function queueWhere(actor: Actor, f: SchedulingFilters) {
  const parts: Prisma.Sql[] = [];
  for (const key of ['recipient','customerName','occurrence'] as const) {
    if (f[key]) parts.push(sql`strpos(ssa_search_text(${Prisma.raw('"'+key+'"')}),ssa_search_text(${f[key]})) > 0`);
  }
  if (f.number) parts.push(sql`number = ${f.number}`);
  if (f.cnpj) parts.push(sql`upper(translate(cnpj,'./- ','')) = upper(translate(${f.cnpj},'./- ',''))`);
  if (f.batchId) parts.push(sql`EXISTS (SELECT FROM logistics_document_versions v
    WHERE v.document_id=documents.id AND v.batch_id=${f.batchId}::uuid)`);
  if (f.note) parts.push(sql`EXISTS (SELECT FROM ssa_scheduling_work_events e WHERE e.branch_id=${actor.branchId}::uuid
    AND e.document_id=documents.id AND strpos(ssa_search_text(e.note),ssa_search_text(${f.note})) > 0)`);
  if (f.clientId) parts.push(sql`"customerId" = ${f.clientId}::uuid`);
  if (f.programmed !== 'all') parts.push(sql`programmed = ${f.programmed === 'only'}`);
  if (f.type) parts.push(sql`type = ${f.type}`);
  if (f.match) parts.push(f.match === 'unidentified' ? sql`match <> 'identified'` : sql`match = ${f.match}`);
  if (f.sourceUserRule) parts.push(sql`"sourceUserRule" = ${f.sourceUserRule}`);
  const users = (values: string[]) => sql`SELECT ssa_scheduling_user_key(v) FROM unnest(${values}::text[]) v`;
  if (f.sourceUser) parts.push(sql`"userKey" IN (${users(f.sourceUser)})`);
  if (f.excludeSourceUser) parts.push(sql`NOT EXISTS (SELECT 1 FROM (${users(f.excludeSourceUser)}) x(k) WHERE x.k="userKey")`);
  if (f.ownerId) parts.push(sql`"ownerId" = ${f.ownerId}::uuid`);
  if (f.status) parts.push(sql`status = ${f.status}`);
  if (f.unit) parts.push(sql`ssa_search_text(unit) = ssa_search_text(${f.unit})`);
  if (f.issuedFrom) parts.push(sql`left("issuedAt",10) >= ${f.issuedFrom}`);
  if (f.issuedTo) parts.push(sql`left("issuedAt",10) <= ${f.issuedTo}`);
  if (f.dueFrom) parts.push(sql`left("dueAt",10) >= ${f.dueFrom}`);
  if (f.dueTo) parts.push(sql`left("dueAt",10) <= ${f.dueTo}`);
  if (f.queue === 'completed') parts.push(sql`terminal`);
  else if (f.queue) {
    parts.push(sql`NOT terminal`);
    const assignment = {
      available: sql`"ownerId" IS NULL`, team: sql`"ownerId" IS NOT NULL`,
      mine: sql`"ownerId" = ${actor.id}::uuid`, others: sql`"ownerId" <> ${actor.id}::uuid`,
    };
    parts.push(assignment[f.queue]);
  }
  if (f.q) {
    if (/^\d{44}$/.test(f.q)) parts.push(sql`"accessKey" = ${f.q}`);
    else parts.push(sql`(strpos(ssa_search_text(concat_ws(' ',number,recipient,cnpj,"customerName","sourceUser")),
      ssa_search_text(${f.q})) > 0 OR strpos(upper(translate(cnpj,'./-','')), nullif(upper(translate(${f.q},'./-','')),'')) > 0)`);
  }
  return parts.length ? sql`WHERE ${Prisma.join(parts, ' AND ')}` : Prisma.empty;
}

export function queueOrder(f: SchedulingFilters) {
  // Both identifier and direction come from closed enums.
  const column = f.sort === 'type' ? sql`CASE type WHEN 'CTE' THEN 0 WHEN 'RPS' THEN 1 WHEN 'OTHER' THEN 2 ELSE 3 END`
    : Prisma.raw('"' + f.sort + '"');
  return sql`ORDER BY ${column} ${Prisma.raw(f.direction)} NULLS LAST, number, id`;
}
