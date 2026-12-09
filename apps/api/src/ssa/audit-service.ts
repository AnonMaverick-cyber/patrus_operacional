import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import type { Actor } from '../access';
import { db, type Tx } from '../db';
import { audit } from '../ledger';
import { parse } from '../validation';
import { readAuditWorkbook } from './audit-workbook';

type AuditRow = Awaited<ReturnType<typeof readAuditWorkbook>>['rows'][number];
type ImportBatch = {
  id: string;
  filename: string;
  referenceAt: Date;
  receivedAt: Date;
  rows: number;
  applied: number;
  ignored: number;
};

const importColumns = Prisma.sql`id, filename, reference_at AS "referenceAt", received_at AS "receivedAt",
  row_count AS "rows", applied, row_count - applied AS ignored`;
const referenceSchema = z.iso.datetime({ offset: true });

async function existingImport(client: Tx, branchId: string, hash: string) {
  const [batch] = await client.$queryRaw<ImportBatch[]>`
    SELECT ${importColumns} FROM ssa_audit_imports
    WHERE branch_id = ${branchId}::uuid AND file_hash = ${hash}
    ORDER BY reference_at DESC LIMIT 1
  `;
  return batch;
}

async function storeRows(tx: Tx, branchId: string, importId: string, rows: AuditRow[]) {
  const chunkSize = 750;
  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    const chunk = JSON.stringify(rows.slice(offset, offset + chunkSize));
    await tx.$executeRaw`
      INSERT INTO ssa_audit_rows (
        branch_id, import_id, process_key, row_key, process_number, document_number, process_status,
        opened_at, closed_at, last_scan_at, document_status, city, route, volumes, fields
      )
      SELECT ${branchId}::uuid, ${importId}::uuid, "processKey", "key", "processNumber", "documentNumber",
        "processStatus", "openedAt" AT TIME ZONE 'America/Bahia', "closedAt" AT TIME ZONE 'America/Bahia',
        "lastScanAt" AT TIME ZONE 'America/Bahia', "documentStatus", city, route, volumes, fields
      FROM jsonb_to_recordset(${chunk}::jsonb) AS row(
        "processKey" text, "key" text, "processNumber" text, "documentNumber" text,
        "processStatus" text, "openedAt" timestamp, "closedAt" timestamp, "lastScanAt" timestamp,
        "documentStatus" text, city text, route text, volumes integer, fields jsonb
      )
    `;
  }
}

export async function importAudits(actor: Actor, sourceName: string, buffer: Buffer, reference: unknown) {
  const referenceAt = reference == null || reference === ''
    ? new Date()
    : new Date(parse(referenceSchema, reference));
  const filename = path.basename(sourceName).replace(/[\x00-\x1F\x7F]/g, '').slice(0, 200);
  const hash = createHash('sha256').update(buffer).digest('hex');
  const previous = await existingImport(db, actor.branchId, hash);
  if (previous) return { ...previous, reused: true };
  const { rows, sourceRows } = await readAuditWorkbook(buffer);
  const processKeys = [...new Set(rows.map(row => row.processKey))];

  return db.$transaction(async tx => {
    const [batch] = await tx.$queryRaw<ImportBatch[]>`
      INSERT INTO ssa_audit_imports (branch_id, actor_id, filename, file_hash, reference_at, row_count, applied)
      VALUES (${actor.branchId}::uuid, ${actor.id}::uuid, ${filename}, ${hash}, ${referenceAt}, ${sourceRows}, 0)
      ON CONFLICT (branch_id, file_hash, reference_at) DO NOTHING
      RETURNING ${importColumns}
    `;
    if (!batch) return { ...await existingImport(tx, actor.branchId, hash), reused: true };

    // A whole process is one snapshot. The sheet can repeat a document within
    // that process and those rows represent distinct observations in the source.
    const changed = await tx.$queryRaw<{ processKey: string }[]>`
      INSERT INTO ssa_audit_processes (branch_id, process_key, import_id, reference_at)
      SELECT ${actor.branchId}::uuid, process_key, ${batch.id}::uuid, ${referenceAt}
      FROM unnest(${processKeys}::text[]) AS keys(process_key)
      ORDER BY process_key
      ON CONFLICT (branch_id, process_key) DO UPDATE
        SET import_id = EXCLUDED.import_id, reference_at = EXCLUDED.reference_at
        WHERE ssa_audit_processes.reference_at < EXCLUDED.reference_at
      RETURNING process_key AS "processKey"
    `;
    const acceptedKeys = new Set(changed.map(row => row.processKey));
    const acceptedRows = rows.filter(row => acceptedKeys.has(row.processKey));
    await storeRows(tx, actor.branchId, batch.id, acceptedRows);

    const applied = acceptedRows.length;
    await tx.$executeRaw`
      UPDATE ssa_audit_imports SET applied = ${applied}
      WHERE branch_id = ${actor.branchId}::uuid AND id = ${batch.id}::uuid
    `;
    const result = { ...batch, applied, ignored: sourceRows - applied };
    await audit(tx, actor, 'IMPORT', 'operational-audits', batch.id, result);
    return result;
  }, { isolationLevel: 'ReadCommitted', maxWait: 15000, timeout: 30000 });
}

export async function listAuditImports(branchId: string) {
  return { items: await db.$queryRaw<ImportBatch[]>`
    SELECT ${importColumns} FROM ssa_audit_imports WHERE branch_id = ${branchId}::uuid
    ORDER BY received_at DESC, id LIMIT 30
  ` };
}

const optionalDay = z.union([z.iso.date(), z.literal('')]).default('');
const filtersSchema = z.object({
  q: z.string().trim().max(180).default(''),
  status: z.string().trim().max(180).default(''),
  documentStatus: z.string().trim().max(180).default(''),
  from: optionalDay,
  to: optionalDay,
  active: z.enum(['0', '1', '']).default('0'),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
}).refine(filters => !filters.from || !filters.to || filters.from <= filters.to, {
  path: ['to'], message: 'A data final deve ser igual ou posterior à inicial.',
});
const auditPageSize = 30;
const activeDocument = Prisma.sql`
  upper(translate(trim(coalesce(r.document_status, '')), 'íÍ', 'iI')) NOT IN ('ARQUIVADO', 'CONCLUIDO')
`;

export async function listAudits(branchId: string, query: unknown) {
  const filters = parse(filtersSchema, query);
  const records = Prisma.sql`
    FROM ssa_audit_processes p JOIN ssa_audit_rows r
      ON r.branch_id = p.branch_id AND r.import_id = p.import_id AND r.process_key = p.process_key
    WHERE p.branch_id = ${branchId}::uuid
  `;
  const conditions: Prisma.Sql[] = [];
  if (filters.q) conditions.push(Prisma.sql`strpos(
    lower(concat_ws(' ', r.process_number, r.document_number, r.city, r.route, r.fields->>'Destinatário')),
    lower(${filters.q})
  ) > 0`);
  if (filters.status) conditions.push(Prisma.sql`r.process_status = ${filters.status}`);
  if (filters.documentStatus) conditions.push(Prisma.sql`r.document_status = ${filters.documentStatus}`);
  if (filters.from) conditions.push(Prisma.sql`r.opened_at >= (${filters.from}::date::timestamp AT TIME ZONE 'America/Bahia')`);
  if (filters.to) conditions.push(Prisma.sql`r.opened_at < ((${filters.to}::date + 1)::timestamp AT TIME ZONE 'America/Bahia')`);
  if (filters.active === '1') conditions.push(activeDocument);
  const filtered = conditions.length ? Prisma.sql`${records} AND ${Prisma.join(conditions, ' AND ')}` : records;
  const direction = filters.active === '1' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
  const [items, [count], [options]] = await db.$transaction([
    db.$queryRaw`
      SELECT r.import_id::text || ':' || r.row_key AS "key",
        r.process_number AS "processNumber", r.document_number AS "documentNumber",
        r.process_status AS "processStatus", r.opened_at AS "openedAt", r.closed_at AS "closedAt",
        r.last_scan_at AS "lastScanAt", r.document_status AS "documentStatus", r.city, r.route, r.volumes,
        p.reference_at AS "referenceAt", r.fields
      ${filtered}
      ORDER BY r.opened_at ${direction}, r.process_number, r.process_key, r.row_key
      LIMIT ${auditPageSize} OFFSET ${(filters.page - 1) * auditPageSize}
    `,
    db.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total ${filtered}`,
    db.$queryRaw<{
      statuses: string[];
      documentStatuses: string[];
      latestReferenceAt: Date | null;
      summary: { processes: number; rows: number; activeRows: number };
    }[]>`
      SELECT coalesce(array_agg(DISTINCT r.process_status ORDER BY r.process_status), ARRAY[]::text[]) AS statuses,
        coalesce(array_agg(DISTINCT r.document_status ORDER BY r.document_status)
          FILTER (WHERE r.document_status IS NOT NULL), ARRAY[]::text[]) AS "documentStatuses",
        max(p.reference_at) AS "latestReferenceAt",
        jsonb_build_object(
          'processes', count(DISTINCT r.process_key),
          'rows', count(*),
          'activeRows', count(*) FILTER (WHERE ${activeDocument})
        ) AS summary
      ${records}
    `,
  ], { isolationLevel: 'RepeatableRead' });
  return { items, total: count.total, page: filters.page, pageSize: auditPageSize, ...options };
}
