import { NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Actor } from '../access';
import { db } from '../db';
import { ensure } from '../validation';
import { columns, headers } from './import-reader';

export const comparisonKinds = ['added', 'absent', 'modified', 'unchanged'] as const;
type Kind = typeof comparisonKinds[number];
type Payload = {
  data: Record<string, string | number | null>;
  extra: Record<string, { label: string; value: unknown }>;
};
type Pair = { id: string; kind: Kind; previous: Payload | null; current: Payload | null };
const restricted = new Set('I J L M N O P Q Z AA AB AF AY BD AN AP BI BJ BK BL BM'.split(' '));
const partyLabels: Record<string,string> = {
  J:'CGC/CPF do tomador', M:'CGC/CPF do remetente', O:'CGC/CPF do destinatário', Q:'CGC/CPF do recebedor',
  AY:'Motorista da viagem de origem', BD:'Motorista da viagem atual',
};
const pageSize = 20;

function fields(pair: Pair, privileged: boolean) {
  const changes: { label: string; before?: unknown; after?: unknown }[] = [];
  function add(label: string, before: unknown, after: unknown, hidden: boolean) {
    if (JSON.stringify(before) === JSON.stringify(after)) return;
    changes.push({ label, before: hidden && before != null ? 'Restrito' : before,
      after: hidden && after != null ? 'Restrito' : after });
  }
  columns.forEach((key,i) => add(partyLabels[key] ?? headers[i], pair.previous?.data[key],
    pair.current?.data[key], !privileged && restricted.has(key)));
  const extraKeys = new Set([...Object.keys(pair.previous?.extra ?? {}), ...Object.keys(pair.current?.extra ?? {})]);
  for (const key of extraKeys) {
    const previous = pair.previous?.extra[key], current = pair.current?.extra[key];
    add(current?.label ?? previous!.label, previous?.value, current?.value, !privileged);
  }
  return changes;
}

export function schedulingBatchCatalog(actor: Actor) {
  return db.$queryRaw<{id:string;filename:string;reference_at:Date;status:string;mode:string}[]>`
    SELECT id,filename,reference_at,status,mode FROM data_import_batches
    WHERE branch_id=${actor.branchId}::uuid AND status IN ('PUBLISHED','PROCESSING','PREVIEW')
    ORDER BY reference_at DESC,created_at DESC,id`;
}

export async function compareSchedulingBatches(actor: Actor, before: string, after: string, kind: Kind, page: number) {
  ensure(before !== after, 'Selecione dois lotes diferentes.');
  const privileged = ['ADMIN','SUPERADMIN','SUPERVISOR'].includes(actor.role);
  return db.$transaction(async tx => {
    const batches = await tx.$queryRaw<{id:string}[]>`SELECT id FROM data_import_batches
      WHERE branch_id=${actor.branchId}::uuid AND status='PUBLISHED' AND id IN (${before}::uuid,${after}::uuid)`;
    if (batches.length !== 2) throw new NotFoundException('Lote publicado não encontrado nesta filial.');
    const observations = (id: string) => Prisma.sql`SELECT document_id,source_digest FROM logistics_document_observations
      WHERE batch_id=${id}::uuid AND NOT missing`;
    // The source digest retains the submitted fields even when a later partial
    // import changes the projected document. Column positions are metadata.
    const extraValues = (payload: Prisma.Sql) => Prisma.sql`(SELECT jsonb_object_agg(key,value->'value')
      FROM jsonb_each(${payload}->'extra'))`;
    const [result] = await tx.$queryRaw<{counts:Record<Kind,number>;items:Pair[]}[]>(Prisma.sql`
      WITH pairs AS MATERIALIZED (
        SELECT coalesce(a.document_id,b.document_id) id,a.source_digest prior,b.source_digest next,
          CASE WHEN a.document_id IS NULL THEN 'added' WHEN b.document_id IS NULL THEN 'absent'
            WHEN a.source_digest=b.source_digest THEN 'unchanged'
            WHEN p.payload->'data' IS DISTINCT FROM n.payload->'data' THEN 'modified'
            WHEN ${extraValues(Prisma.sql`p.payload`)} IS DISTINCT FROM ${extraValues(Prisma.sql`n.payload`)} THEN 'modified'
            ELSE 'unchanged' END kind
        FROM (${observations(before)}) a FULL JOIN (${observations(after)}) b USING(document_id)
        LEFT JOIN ssa_content p ON p.digest=a.source_digest AND a.source_digest<>b.source_digest
        LEFT JOIN ssa_content n ON n.digest=b.source_digest AND a.source_digest<>b.source_digest
      ), selected AS (
        SELECT * FROM pairs WHERE kind=${kind} ORDER BY id LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}
      )
      SELECT (SELECT jsonb_build_object('added',count(*) FILTER(WHERE kind='added'),
        'absent',count(*) FILTER(WHERE kind='absent'),'modified',count(*) FILTER(WHERE kind='modified'),
        'unchanged',count(*) FILTER(WHERE kind='unchanged')) FROM pairs) counts,
        coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.id,'kind',s.kind,'previous',p.payload,'current',n.payload) ORDER BY s.id)
          FROM selected s LEFT JOIN ssa_content p ON p.digest=s.prior LEFT JOIN ssa_content n ON n.digest=s.next),'[]') items`);
    return { counts: result.counts, total: result.counts[kind], page, pageSize,
      items: result.items.map(pair => {
        const data = (pair.current ?? pair.previous)!.data;
        return { id: pair.id, number: data.E, series: data.F, type: data.G, issuer: data.C,
          fields: fields(pair, privileged) };
      }) };
  }, { isolationLevel:'RepeatableRead', timeout:60000 });
}
