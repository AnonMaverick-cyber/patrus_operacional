import { Prisma } from '@prisma/client';
import { authorize, type Actor } from '../access';
import { db, type Tx } from '../db';
import { audit } from '../ledger';
import { normalizeSchedulingCnpj } from './scheduling-clients-cnpj';
import { queueOrder, queueWhere, schedulingFilters, type SchedulingFilters } from './scheduling-queue-filters';

const sql = Prisma.sql;
type Classification = 'SIM' | 'NAO' | 'UNCLASSIFIED';
type QueueItem = {
  id: string; type: 'CTE' | 'RPS' | 'OTHER' | 'UNKNOWN'; number: string | null; series: string | null;
  recipient: string | null; cnpj: string | null; customerId: string | null; customerName: string | null;
  customerStatus: string | null; match: 'identified' | 'missing' | 'invalid' | 'unregistered';
  occurrence: string | null; programmed: boolean; sourceUser: string | null; sourceUserRule: Classification;
  unit: string | null; issuedAt: string | null; dueAt: string | null; accessKey?: string | null;
  ownerId: string | null; ownerName: string | null; status: string | null; version: number;
};
type QueuePage = {
  items: QueueItem[]; sourceUsers: { name: string; count: number; classification: Classification }[];
  owners: { id: string; name: string }[]; statuses: string[];
  indicators: Record<'total' | 'cte' | 'rps' | 'other' | 'unknown' | 'programmed' | 'identified' | 'unidentified', number>;
};

async function queueRelation(tx: Tx, actor: Actor, f: SchedulingFilters) {
  const active = sql`d.branch_id=${actor.branchId}::uuid AND d.active AND NOT d.missing AND NOT d.historical_only`;
  // DADOS!H2 looks up CGC/CPF3, next to Destinatario. O is its canonical import column.
  // Validate distinct source strings once, with the same verifier as the master (including alphanumeric CNPJ).
  const references = await tx.$queryRaw<{ raw: string }[]>(sql`
    SELECT DISTINCT d.data->>'O' AS raw FROM logistics_documents d WHERE ${active} AND d.data->>'O' IS NOT NULL`);
  const valid = Object.create(null) as Record<string, string>;
  for (const { raw } of references) {
    const key = normalizeSchedulingCnpj(raw);
    if (key) valid[raw] = key;
  }
  return sql`WITH documents AS (
    SELECT d.id,
      CASE upper(regexp_replace(d.data->>'G','[-[:space:]]','','g'))
        WHEN 'CTE' THEN 'CTE' WHEN 'RPS' THEN 'RPS'
        ELSE CASE WHEN nullif(trim(d.data->>'G'),'') IS NULL THEN 'UNKNOWN' ELSE 'OTHER' END END AS type,
      nullif(trim(d.data->>'E'),'') AS number, nullif(trim(d.data->>'F'),'') AS series,
      nullif(trim(d.data->>'N'),'') AS recipient, nullif(trim(d.data->>'O'),'') AS cnpj,
      c.id AS "customerId", c.legal_name AS "customerName", c.status AS "customerStatus",
      CASE WHEN nullif(regexp_replace(replace(d.data->>'O',chr(160),' '),'[[:space:]]','','g'),'') IS NULL THEN 'missing'
        WHEN tax.key IS NULL THEN 'invalid' WHEN c.id IS NULL THEN 'unregistered' ELSE 'identified' END AS match,
      nullif(trim(d.data->>'AL'),'') AS occurrence, ssa_scheduling_programmed(d.data->>'AL') AS programmed,
      nullif(trim(regexp_replace(replace(d.data->>'BL',chr(160),' '),'[[:space:]]+',' ','g')),'') AS "sourceUser",
      ssa_scheduling_user_key(d.data->>'BL') AS "userKey", coalesce(r.classification,'UNCLASSIFIED') AS "sourceUserRule",
      nullif(trim(d.data->>'AE'),'') AS unit, nullif(d.data->>'V','') AS "issuedAt",
      coalesce(nullif(d.data->>'X',''),nullif(d.data->>'W','')) AS "dueAt",
      CASE WHEN upper(regexp_replace(d.data->>'G','[-[:space:]]','','g'))='CTE' THEN d.access_key END AS "accessKey",
      w.owner_id AS "ownerId", u.name AS "ownerName", w.status, coalesce(w.version,0) AS version
    FROM logistics_documents d
    LEFT JOIN jsonb_each_text(${JSON.stringify(valid)}::jsonb) tax ON tax.key=d.data->>'O'
    LEFT JOIN ssa_scheduling_clients c ON c.branch_id=d.branch_id AND c.cnpj_normalized=tax.value
    LEFT JOIN ssa_scheduling_rules r ON r.branch_id=d.branch_id AND r.source_user_key=ssa_scheduling_user_key(d.data->>'BL')
    LEFT JOIN ssa_scheduling_work w ON w.branch_id=d.branch_id AND w.document_id=d.id
    LEFT JOIN users u ON u.id=w.owner_id
    WHERE ${active}
  ), filtered AS (SELECT * FROM documents ${queueWhere(actor, f)})`;
}

function fields(f: SchedulingFilters) {
  return sql`id,type,number,series,recipient,cnpj,"customerId","customerName","customerStatus",match,
    occurrence,programmed,"sourceUser","sourceUserRule",unit,"issuedAt","dueAt","ownerId","ownerName",status,version
    ${f.includeAccessKey === '1' ? sql`, "accessKey"` : Prisma.empty}`;
}
export async function listSchedulingQueue(actor: Actor, query: unknown) {
  authorize(actor, 'operational');
  const f = schedulingFilters(actor, query);
  return db.$transaction(async tx => {
    const relation = await queueRelation(tx, actor, f);
    const [result] = await tx.$queryRaw<QueuePage[]>(sql`${relation}
      SELECT
        (SELECT jsonb_build_object('total',count(*),'cte',count(*) FILTER (WHERE type='CTE'),
          'rps',count(*) FILTER (WHERE type='RPS'),'other',count(*) FILTER (WHERE type='OTHER'),
          'unknown',count(*) FILTER (WHERE type='UNKNOWN'),'programmed',count(*) FILTER (WHERE programmed),
          'identified',count(*) FILTER (WHERE match='identified'),'unidentified',count(*) FILTER (WHERE match<>'identified'))
          FROM filtered) AS indicators,
        ARRAY(SELECT to_jsonb(item) FROM (SELECT ${fields(f)} FROM filtered ${queueOrder(f)}
          LIMIT ${f.pageSize} OFFSET ${(f.page-1)*f.pageSize}) item) AS items,
        ARRAY(SELECT to_jsonb(opt) FROM (SELECT min("sourceUser") AS name,count(*) AS count,"sourceUserRule" AS classification
          FROM documents WHERE "userKey" IS NOT NULL GROUP BY "userKey","sourceUserRule" ORDER BY name) opt) AS "sourceUsers",
        ARRAY(SELECT to_jsonb(opt) FROM (SELECT DISTINCT "ownerId" AS id,"ownerName" AS name FROM documents
          WHERE "ownerId" IS NOT NULL ORDER BY name,id) opt) AS owners,
        ARRAY(SELECT DISTINCT status FROM documents WHERE status IS NOT NULL ORDER BY status) AS statuses`);
    return { ...result, total: result.indicators.total, page: f.page, pageSize: f.pageSize };
  }, { isolationLevel: 'RepeatableRead', timeout: 30000 });
}

const csvFields: [keyof QueueItem, string][] = [
  ['type', 'Tipo'], ['number', 'Documento'], ['series', 'Série'], ['recipient', 'Destinatário'],
  ['cnpj', 'CNPJ do destinatário'], ['customerName', 'Cliente agendado'], ['match', 'Correspondência'],
  ['occurrence', 'Ocorrência operacional'], ['programmed', 'Entrega programada'], ['sourceUser', 'Usuário que alterou'],
  ['sourceUserRule', 'Exibir'], ['unit', 'Filial atual'], ['issuedAt', 'Emissão'], ['dueAt', 'Previsão'],
  ['status', 'Status da tratativa'], ['ownerName', 'Responsável'],
];
function csvCell(value: unknown) {
  const text = String(value === true ? 'SIM' : value === false ? 'NÃO' : value ?? '');
  const safe = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/u.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export async function exportSchedulingQueue(actor: Actor, query: unknown) {
  authorize(actor, 'operational'); authorize(actor, 'operational', 'export');
  const f = schedulingFilters(actor, query);
  const rows = await db.$transaction(async tx => {
    const relation = await queueRelation(tx, actor, f);
    const items = await tx.$queryRaw<QueueItem[]>(sql`${relation} SELECT ${fields(f)} FROM filtered ${queueOrder(f)}`);
    await audit(tx, actor, 'EXPORT', 'scheduling-queue', actor.branchId, { rows: items.length, accessKey: f.includeAccessKey === '1' });
    return items;
  }, { isolationLevel: 'RepeatableRead', timeout: 30000 });
  const columns = [...csvFields];
  if (f.includeAccessKey === '1') columns.push(['accessKey', 'Chave CT-e']);
  return '\uFEFF' + [columns.map(([,label]) => csvCell(label)).join(','),
    ...rows.map(row => columns.map(([key]) => csvCell(row[key])).join(','))].join('\r\n');
}
