import { ensure } from '../validation';
import { Prisma } from '@prisma/client';
import { authorize, type Actor } from '../access';
import { db, type Tx } from '../db';
import { audit } from '../ledger';
import { queueOrder, queueWhere, schedulingFilters, type SchedulingFilters } from './scheduling-queue-filters';

const sql = Prisma.sql;
type Classification = 'SIM' | 'NAO' | 'UNCLASSIFIED';
type QueueItem = {
  id: string; type: 'CTE' | 'RPS' | 'OTHER' | 'UNKNOWN'; number: string | null; series: string | null;
  recipient: string | null; cnpj: string | null; customerId: string | null; customerName: string | null;
  customerStatus: string | null; match: 'identified' | 'missing' | 'invalid' | 'unregistered';
  sender: string | null; issueBranch: string | null; district: string | null; city: string | null; invoice: string | null; currentTrip: string | null; driver: string | null; trailer2: string | null; trailer3: string | null; volumes: string | null; freight: string | null; control: string | null;
  occurrence: string | null; programmed: boolean; sourceUser: string | null; sourceUserRule: Classification;
  unit: string | null; issuedAt: string | null; dueAt: string | null; accessKey?: string | null;
  ownerId: string | null; ownerName: string | null; status: string | null; statusLabel: string | null; version: number;
};
type QueuePage = {
  items: QueueItem[]; sourceUsers: { name: string; count: number; classification: Classification }[];
  logisticsStatuses: string[]; occurrences: string[];
  owners: { id: string; name: string }[]; statuses: string[]; statusLabels: Record<string,string>;
  totalVolumes: number; totalFreight: number;
  indicators: Record<'total' | 'cte' | 'rps' | 'other' | 'unknown' | 'programmed' | 'identified' | 'unidentified', number>;
};

export async function schedulingDocuments(tx: Tx, branch: string) {
  const active = sql`d.branch_id=${branch}::uuid AND d.active AND NOT d.missing AND NOT d.historical_only`;
  return sql`WITH documents AS (
    SELECT d.id,
      nullif(trim(d.data->>'AD'),'') AS "logisticsStatus",
      d.extra #> '{DESTINATARIO.,value}' AS "recipientPivotValue",
      d.data->>'L' AS "sender",
      d.data->>'C' AS "issueBranch",
      d.data->>'R' AS "district",
      d.data->>'S' AS "city",
      d.data->>'AJ' AS "invoice",
      d.data->>'BB' AS "currentTrip",
      d.data->>'AY' AS "driver",
      d.data->>'BG' AS "trailer2",
      d.data->>'BH' AS "trailer3",
      d.data->>'AI' AS "volumes",
      d.data->>'AA' AS "freight",
      CASE WHEN nullif(trim(d.data->>'E'),'') IS NULL THEN 'SEM DOCUMENTO'
        WHEN ssa_scheduling_programmed(d.data->>'AL') THEN 'ENTREGA PROGRAMADA'
        WHEN r.classification='SIM' THEN 'LIBERADO' ELSE 'USUÁRIO NÃO LIBERADO' END AS control,
      CASE upper(regexp_replace(d.data->>'G','[-[:space:]]','','g'))
        WHEN 'CTE' THEN 'CTE' WHEN 'RPS' THEN 'RPS'
        ELSE CASE WHEN nullif(trim(d.data->>'G'),'') IS NULL THEN 'UNKNOWN' ELSE 'OTHER' END END AS type,
      nullif(trim(d.data->>'E'),'') AS number, nullif(trim(d.data->>'F'),'') AS series,
      nullif(trim(d.data->>'N'),'') AS recipient, nullif(trim(d.data->>'O'),'') AS cnpj,
      c.id AS "customerId", c.legal_name AS "customerName", c.status AS "customerStatus",
      CASE WHEN c.id IS NOT NULL THEN 'identified' WHEN nullif(regexp_replace(replace(d.data->>'O',chr(160),' '),'[[:space:]]','','g'),'') IS NULL THEN 'missing'
        WHEN ssa_scheduling_cnpj(d.data->>'O') IS NULL THEN 'invalid' ELSE 'unregistered' END AS match,
      nullif(trim(d.data->>'AL'),'') AS occurrence, ssa_scheduling_programmed(d.data->>'AL') AS programmed,
      nullif(trim(regexp_replace(replace(d.data->>'BL',chr(160),' '),'[[:space:]]+',' ','g')),'') AS "sourceUser",
      ssa_scheduling_user_key(d.data->>'BL') AS "userKey", coalesce(r.classification,'UNCLASSIFIED') AS "sourceUserRule",
      nullif(trim(d.data->>'AE'),'') AS unit, nullif(d.data->>'V','') AS "issuedAt",
      coalesce(nullif(d.data->>'X',''),nullif(d.data->>'W','')) AS "dueAt",
      CASE WHEN upper(regexp_replace(d.data->>'G','[-[:space:]]','','g'))='CTE' THEN d.access_key END AS "accessKey",
      w.owner_id AS "ownerId", u.name AS "ownerName", w.status, s.label AS "statusLabel", coalesce(s.terminal,false) AS terminal, coalesce(w.version,0) AS version
    FROM logistics_documents d
    LEFT JOIN ssa_scheduling_clients c ON c.branch_id=d.branch_id AND c.id=d.scheduling_client_id
    LEFT JOIN ssa_scheduling_rules r ON r.branch_id=d.branch_id AND r.source_user_key=ssa_scheduling_user_key(d.data->>'BL')
    LEFT JOIN ssa_scheduling_work w ON w.branch_id=d.branch_id AND w.document_id=d.id
    LEFT JOIN ssa_scheduling_status s ON s.branch_id=w.branch_id AND s.key=w.status
    LEFT JOIN users u ON u.id=w.owner_id
    WHERE ${active}
  )`;
}

export async function queueRelation(tx: Tx, actor: Actor, f: SchedulingFilters) {
  return sql`${await schedulingDocuments(tx, actor.branchId)}, filtered AS (SELECT * FROM documents ${queueWhere(actor, f)})`;
}

function fields(f: SchedulingFilters) {
  return sql`"sender","issueBranch","district","city","invoice","currentTrip","driver","trailer2","trailer3","volumes","freight","control",
    id,type,number,series,recipient,cnpj,"customerId","customerName","customerStatus",match,
    occurrence,programmed,"sourceUser","sourceUserRule",unit,"issuedAt","dueAt","ownerId","ownerName",status,"statusLabel",version
    ${f.includeAccessKey === '1' ? sql`, "accessKey"` : Prisma.empty}`;
}
export async function listSchedulingQueue(actor: Actor, query: unknown) {
  authorize(actor, 'operational');
  const f = schedulingFilters(actor, query);
  return db.$transaction(async tx => {
    const relation = await queueRelation(tx, actor, f);
    const [result] = await tx.$queryRaw<QueuePage[]>(sql`${relation}
      SELECT
        (SELECT coalesce(sum(CASE WHEN volumes ~ '^[+-]?[0-9]+([.][0-9]+)?$' THEN volumes::numeric END),0)::float8 FROM filtered) AS "totalVolumes",
        (SELECT coalesce(sum(CASE WHEN freight ~ '^[+-]?[0-9]+([.][0-9]+)?$' THEN freight::numeric END),0)::float8 FROM filtered) AS "totalFreight",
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
        ARRAY(SELECT DISTINCT "logisticsStatus" FROM documents WHERE "logisticsStatus" IS NOT NULL ORDER BY 1) AS "logisticsStatuses",
        ARRAY(SELECT DISTINCT occurrence FROM documents WHERE occurrence IS NOT NULL ORDER BY 1) AS occurrences,
        ARRAY(SELECT DISTINCT status FROM documents WHERE status IS NOT NULL ORDER BY status) AS statuses,
        (SELECT jsonb_object_agg(key,label) FROM ssa_scheduling_status WHERE branch_id=${actor.branchId}::uuid) AS "statusLabels"`);
    return { ...result, total: result.indicators.total, page: f.page, pageSize: f.pageSize };
  }, { isolationLevel: 'RepeatableRead', timeout: 30000 });
}

const csvFields: [keyof QueueItem, string][] = [
  ['sender','Remetente'], ['issueBranch','Filial de emissão'], ['district','Bairro'], ['city','Cidade de destino'], ['invoice','Número NF'], ['currentTrip','Viagem atual'], ['driver','Motorista'], ['trailer2','Veículo 2'], ['trailer3','Veículo 3'], ['volumes','Volumes'], ['freight','Valor do frete'], ['control','Controle de agendamento'],
  ['type', 'Tipo'], ['number', 'Documento'], ['series', 'Série'], ['recipient', 'Destinatário'],
  ['cnpj', 'CNPJ do destinatário'], ['customerName', 'Cliente agendado'], ['match', 'Correspondência'],
  ['occurrence', 'Ocorrência operacional'], ['programmed', 'Entrega programada'], ['sourceUser', 'Usuário que alterou'],
  ['sourceUserRule', 'Exibir'], ['unit', 'Filial atual'], ['issuedAt', 'Emissão'], ['dueAt', 'Previsão'],
  ['statusLabel', 'Status da tratativa'], ['ownerName', 'Responsável'],
];
function csvCell(value: unknown) {
  const text = String(value === true ? 'SIM' : value === false ? 'NÃO' : value ?? '');
  const safe = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/u.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

async function schedulingExport(actor: Actor, query: unknown, format: 'csv'|'xlsx') {
  authorize(actor, 'operational'); authorize(actor, 'operational', 'export');
  ensure(query && typeof query === 'object' && !Array.isArray(query), 'Consulta inválida.');
  const {columns: requested, ...filters} = query as Record<string,unknown>;
  const f = schedulingFilters(actor, filters);
  const available = [...csvFields];
  if (f.includeAccessKey === '1') available.push(['accessKey','Chave CT-e']);
  let columns = available;
  if (requested !== undefined) {
    ensure(typeof requested === 'string' && requested.length <= 1024, 'Seleção de colunas inválida.');
    const keys = requested.split(',');
    ensure(new Set(keys).size === keys.length, 'Coluna repetida.');
    columns = keys.map(key => {
      const field = available.find(([name]) => name === key);
      ensure(field, 'Coluna inválida ou indisponível.');
      return field;
    });
  }
  const rows = await db.$transaction(async tx => {
    const relation = await queueRelation(tx, actor, f);
    const items = await tx.$queryRaw<QueueItem[]>(sql`${relation} SELECT ${fields(f)} FROM filtered ${queueOrder(f)}`);
    await audit(tx, actor, 'EXPORT', 'scheduling-queue', actor.branchId, { rows: items.length, format, accessKey: f.includeAccessKey === '1' });
    return items;
  }, { isolationLevel: 'RepeatableRead', timeout: 30000 });
  return {rows,columns};
}

export async function exportSchedulingWorkbook(actor:Actor,query:unknown) {
  const {rows,columns}=await schedulingExport(actor,query,'xlsx');
  const XLS=await import('@e965/xlsx');
  const sheet=XLS.utils.aoa_to_sheet([columns.map(([,label])=>label),
    ...rows.map(row=>columns.map(([key])=>row[key]??''))]);
  const workbook=XLS.utils.book_new();
  XLS.utils.book_append_sheet(workbook,sheet,'Agendamento');
  return XLS.write(workbook,{bookType:'xlsx',type:'buffer'}) as Buffer;
}

export async function exportSchedulingQueue(actor: Actor, query: unknown) {
  const {rows,columns}=await schedulingExport(actor,query,'csv');
  return '\uFEFF' + [columns.map(([,label]) => csvCell(label)).join(','),
    ...rows.map(row => columns.map(([key]) => csvCell(row[key])).join(','))].join('\r\n');
}
