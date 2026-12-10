import { ConflictException, ForbiddenException } from '@nestjs/common';
import { z } from 'zod';
import type { Actor } from '../access';
import { db } from '../db';
import { ensure, parse } from '../validation';
import { headers } from './import-reader';
import { normalizeHeader } from './import-layout';
import type { SchedulingProfile } from './scheduling-imports-layout';

export const modes = z.enum(['incremental','full','historical']);
export const previewInput = z.object({
  referenceAt:z.iso.datetime({offset:true}), templateId:z.uuid().optional(),
  mode:modes.default('incremental'), confirmFullCoverage:z.enum(['true','false']).optional(),
  coverageFrom:z.iso.date().optional(), coverageTo:z.iso.date().optional(),
}).strict().refine(p => p.mode !== 'full' || p.confirmFullCoverage === 'true','Confirme a cobertura completa.')
  .refine(p => !p.coverageFrom && !p.coverageTo || p.mode === 'full' && !!p.coverageFrom && !!p.coverageTo && p.coverageFrom <= p.coverageTo,
    'Informe as duas datas da cobertura em ordem no modo completo.');

export function templates(actor:Actor) {
  return db.$queryRaw<SchedulingProfile[]>`SELECT id,name,version,mode,aliases FROM ssa_scheduling_templates
    WHERE branch_id=${actor.branchId}::uuid ORDER BY name,version DESC`;
}
export async function templateById(actor:Actor,id:string) {
  const [item] = await db.$queryRaw<SchedulingProfile[]>`SELECT id,name,version,mode,aliases FROM ssa_scheduling_templates
    WHERE branch_id=${actor.branchId}::uuid AND id=${id}::uuid`;
  ensure(item,'Versão do modelo não encontrada nesta filial.');
  return item;
}
export async function saveTemplate(actor:Actor,body:unknown) {
  if (!['ADMIN','SUPERADMIN'].includes(actor.role)) throw new ForbiddenException('Edição de modelos restrita à administração.');
  const {name,mode,aliases,previousVersion} = parse(z.object({
    name:z.string().trim().min(1).max(80), mode:modes, previousVersion:z.number().int().min(0),
    aliases:z.array(z.object({source:z.string().trim().min(1).max(120),target:z.enum(headers as [string,...string[]])})).max(65),
  }).strict(),body);
  ensure(new Set(aliases.map(a => normalizeHeader(a.source))).size === aliases.length,'Cabeçalho de origem repetido.');
  const [item] = await db.$queryRaw<SchedulingProfile[]>`INSERT INTO ssa_scheduling_templates(branch_id,name,version,mode,aliases,actor_id)
    SELECT ${actor.branchId}::uuid,${name},${previousVersion+1},${mode},${JSON.stringify(aliases)}::jsonb,${actor.id}::uuid
    WHERE (SELECT coalesce(max(version),0) FROM ssa_scheduling_templates WHERE branch_id=${actor.branchId}::uuid AND name=${name})=${previousVersion}
    ON CONFLICT DO NOTHING RETURNING id,name,version,mode,aliases`;
  if (!item) throw new ConflictException('O modelo mudou. Atualize e revise a versão mais recente.');
  return item;
}
