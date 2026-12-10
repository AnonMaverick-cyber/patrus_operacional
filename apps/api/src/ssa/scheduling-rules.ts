import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { authorize, type Actor } from '../access';
import { db, type Tx } from '../db';
import { ensure, parse } from '../validation';

const classification = z.enum(['SIM', 'NAO', 'UNCLASSIFIED']);
const sourceUser = z.string().trim().min(1).refine(value => !value.includes('\0'), 'Usuário inválido.');
const change = z.strictObject({
  sourceUser, classification, needsReview: z.boolean(), revision: z.number().int().nonnegative(),
});
type Change = z.infer<typeof change>;
type Entry = Omit<Change, 'revision'>;
type Candidate = Entry & {
  key: string; revision: number; previousClassification: Change['classification']; previousReview: boolean;
};
const eligible = Prisma.sql`active AND NOT missing AND NOT historical_only`;
const moduleName = 'scheduling-rules';

export function listSchedulingRules(actor: Actor) {
  authorize(actor, 'operational');
  return db.$queryRaw<(Change & {key:string; documents:number; programmed:number})[]>(Prisma.sql`
    WITH observed AS (
      SELECT ssa_scheduling_user_key(data->>'BL') AS key, min(trim(data->>'BL')) AS name,
        count(*)::int AS documents,
        count(*) FILTER (WHERE ssa_scheduling_programmed(data->>'AL'))::int AS programmed
      FROM logistics_documents WHERE branch_id=${actor.branchId}::uuid AND ${eligible}
      GROUP BY 1
    ), rules AS (SELECT * FROM ssa_scheduling_rules WHERE branch_id=${actor.branchId}::uuid)
    SELECT coalesce(o.key, r.source_user_key) AS key, coalesce(r.source_user, o.name) AS "sourceUser",
      coalesce(r.classification, 'UNCLASSIFIED') AS classification, coalesce(r.needs_review,true) AS "needsReview",
      coalesce(r.revision,0) AS revision, coalesce(o.documents,0) AS documents, coalesce(o.programmed,0) AS programmed
    FROM observed o FULL JOIN rules r ON o.key=r.source_user_key
    WHERE coalesce(o.key,r.source_user_key) IS NOT NULL ORDER BY key`);
}

async function prepare(tx: Tx, branch: string, entries: Entry[]) {
  const rows = await tx.$queryRaw<Candidate[]>`
    WITH input AS (
      SELECT i.*, ssa_scheduling_user_key(i."sourceUser") AS key
      FROM jsonb_to_recordset(${JSON.stringify(entries)}::jsonb)
      AS i("sourceUser" text, classification text, "needsReview" boolean)
    )
    SELECT i.key, coalesce(r.source_user,i."sourceUser") AS "sourceUser", i.classification, i."needsReview",
      coalesce(r.revision,0) AS revision, coalesce(r.classification,'UNCLASSIFIED') AS "previousClassification",
      coalesce(r.needs_review,true) AS "previousReview"
    FROM input i LEFT JOIN ssa_scheduling_rules r ON r.branch_id=${branch}::uuid AND r.source_user_key=i.key
    ORDER BY i.key`;
  ensure(rows.every(row => row.key) && new Set(rows.map(r => r.key)).size === rows.length,
    'A lista contém usuário vazio ou repetido.');
  return rows;
}

const changed = (r: Candidate) => r.classification !== r.previousClassification || r.needsReview !== r.previousReview;

async function persist(tx: Tx, actor: Actor, rows: Candidate[], origin: 'manual' | 'planilha') {
  if (!rows.length) return;
  await tx.$executeRaw`
    INSERT INTO ssa_scheduling_rules (branch_id, source_user_key, source_user, classification, needs_review, revision)
    SELECT ${actor.branchId}::uuid, key, "sourceUser", classification, "needsReview", revision + 1
    FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
      AS i(key text, "sourceUser" text, classification text, "needsReview" boolean, revision int)
    ON CONFLICT (branch_id,source_user_key) DO UPDATE SET classification=excluded.classification,
      needs_review=excluded.needs_review, revision=excluded.revision`;
  await tx.auditLog.createMany({data:rows.map(r => ({
    branchId:actor.branchId, userId:actor.id, module:moduleName, recordId:r.key, action:'CONFIGURE',
    before:{classification:r.previousClassification, needsReview:r.previousReview, revision:r.revision},
    after:{classification:r.classification, needsReview:r.needsReview, revision:r.revision+1,
      sourceUser:r.sourceUser, actorName:actor.name, origin},
  }))});
}

// The branch lock covers first decisions (no row yet) and overlapping manual/legacy edits.
async function lockRules(tx: Tx, branch: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ssa-scheduling-rules'),hashtext(${branch}))`;
}

export async function updateSchedulingRule(actor: Actor, input: unknown) {
  authorize(actor, 'settings', 'edit');
  const edit = parse(change, input);
  return db.$transaction(async tx => {
    await lockRules(tx, actor.branchId);
    const [row] = await prepare(tx, actor.branchId, [edit]);
    if (row.revision !== edit.revision) throw new ConflictException('A regra foi atualizada. Recarregue a lista.');
    if (!row.revision) {
      const found = await tx.$queryRaw(Prisma.sql`SELECT 1 FROM logistics_documents WHERE branch_id=${actor.branchId}::uuid
        AND ${eligible} AND ssa_scheduling_user_key(data->>'BL')=${row.key} LIMIT 1`);
      if (!(found as unknown[]).length) throw new NotFoundException('Usuário da origem ausente nesta filial.');
    }
    if (changed(row)) await persist(tx, actor, [row], 'manual');
    return {revision:row.revision + Number(changed(row))};
  }, {isolationLevel:'ReadCommitted'});
}

export async function schedulingRuleHistory(actor: Actor, input: unknown) {
  authorize(actor, 'operational');
  const filter = parse(z.strictObject({sourceUser, before:z.coerce.number().int().positive().optional()}), input);
  const rows = await db.$queryRaw<{id:string; createdAt:Date; before:Change; after:Change & {actorName:string;origin:string}}[]>`
    SELECT id, "createdAt", before, after FROM audit_logs
    WHERE "branchId"=${actor.branchId}::uuid AND module='scheduling-rules'
      AND "recordId"=ssa_scheduling_user_key(${filter.sourceUser})
      AND (${filter.before ?? null}::int IS NULL OR (after->>'revision')::int < ${filter.before ?? null}::int)
    ORDER BY (after->>'revision')::int DESC LIMIT 26`;
  const items = rows.slice(0,25);
  return {items, before:rows.length > 25 ? items[24].after.revision : null};
}

function legacyEntries(text: string): Entry[] {
  const lines = text.trim().split(/\r\n|\n|\r/).filter(line => line.trim());
  if (/^usu[áa]rio alterou\texibir(?:\t|$)/i.test(lines[0]?.trim() ?? '')) lines.shift();
  ensure(lines.length > 0, 'Cole as colunas Usuário alterou e Exibir.');
  return lines.map((line,index) => {
    const [user, flag] = line.split('\t');
    const name = parse(sourceUser, user);
    const value = flag?.trim().toUpperCase();
    ensure(value === 'SIM' || value === 'NÃO' || value === 'NAO', `Exibir inválido na linha de dados ${index+1}.`);
    return {sourceUser:name, classification:value === 'SIM' ? 'SIM' : 'NAO', needsReview:false};
  });
}

export async function importSchedulingRules(actor: Actor, input: unknown) {
  authorize(actor, 'settings', 'edit');
  const {text, previewHash} = parse(z.strictObject({text:z.string().min(1),previewHash:z.string().regex(/^[a-f0-9]{64}$/).optional()}), input);
  const entries = legacyEntries(text);
  return db.$transaction(async tx => {
    if (previewHash) await lockRules(tx, actor.branchId);
    const rows = await prepare(tx, actor.branchId, entries);
    const hash = createHash('sha256').update(JSON.stringify([actor.branchId,rows])).digest('hex');
    const changes = rows.filter(changed);
    if (previewHash) {
      if (previewHash !== hash) throw new ConflictException('As regras mudaram. Gere uma nova prévia.');
      await persist(tx, actor, changes, 'planilha');
    }
    return {previewHash:hash, changes, unchanged:rows.length-changes.length};
  }, {isolationLevel:'ReadCommitted'});
}
