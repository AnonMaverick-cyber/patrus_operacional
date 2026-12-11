import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import type { Actor } from '../access';
import { ensure, parse } from '../validation';

const text = z.string().trim().min(1).max(250);
const names = z.union([text, z.array(text).min(1).max(1000)]).transform(v => Array.isArray(v) ? v : [v]);
const sorts = ['type', 'number', 'recipient', 'customerName', 'sourceUser', 'unit', 'issuedAt', 'dueAt', 'occurrence'] as const;
const schema = z.strictObject({
  preset: z.enum(['dinamica','dinamica-des','dinamica-2']).optional(),
  logisticsStatus: names.optional(), excludeOccurrence: names.optional(),
  q: z.string().trim().max(250).optional(),
  sender: text.optional(), issueBranch: text.optional(), district: text.optional(), city: text.optional(), invoice: text.optional(), currentTrip: text.optional(), driver: text.optional(), trailer2: text.optional(), trailer3: text.optional(),
  control: z.enum(['SEM DOCUMENTO','ENTREGA PROGRAMADA','LIBERADO','USUÁRIO NÃO LIBERADO']).optional(),
  number: text.optional(), recipient: text.optional(), cnpj: text.optional(), customerName: text.optional(),
  occurrence: text.optional(), note: text.optional(), batchId: z.uuid().optional(),
  clientId: z.uuid().optional(),
  type: z.enum(['CTE', 'RPS', 'OTHER', 'UNKNOWN']).optional(),
  programmed: z.enum(['exclude', 'only', 'all']).optional(),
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
export type SchedulingFilters = ReturnType<typeof schedulingFilters>;

export function schedulingFilters(actor: Actor, query: unknown) {
  const f = parse(schema, query);
  ensure(!f.issuedFrom || !f.issuedTo || f.issuedFrom <= f.issuedTo, 'Intervalo de emissão inválido.');
  ensure(!f.dueFrom || !f.dueTo || f.dueFrom <= f.dueTo, 'Intervalo de previsão inválido.');
  if ((f.includeAccessKey === '1' || /^\d{44}$/.test(f.q ?? '')) &&
      !['ADMIN', 'SUPERADMIN', 'SUPERVISOR'].includes(actor.role)) {
    throw new ForbiddenException('Seu perfil não possui permissão para consultar a chave CT-e.');
  }
  const defaultProgrammed = f.preset ? 'all' : 'exclude';
  return { ...f, programmed: f.programmed ?? defaultProgrammed };
}

const sql = Prisma.sql;
// Visible Bairro items in pivotTable2, resolved through pivotCacheDefinition1.
const simoesDistricts = [
  "Cais , Centro", "CENTRO", "Centro - Pedra",
  "CENTRO - SEDE", "Centro ,Acupe", "Centro Administ",
  "CENTRO ADMINISTRATIVO DA BAHIA", "Centro Cinco Ri", "Centro De Abastecimento",
  "Centro Dentro (Derba", "Centro Historico", "Centro Histórico",
  "CENTRO INDUSTRIAL DE ARATU - CIA SUL", "Centro Passe", "Passe Centro",
  "Centro Baixios", "Alegre De Baixo Atras Do Centro De Abast", "Centro Camarao",
  "Centro-Campinas", "Centro Nazare D", "Centro Aratu",
  "Centro Administrativ", "Centro Sao Migu", "Centro Sao José",
  "Centro De Madre De Deus", "CENTRO INDUSTRIAL", "Centro Porto De",
  "Centro-Cinco Rios", "Acupe Centro", "Centro/ Acupe",
  "Centro Engenho", "Centro Madre De", "Centro De Riach",
  "Centro Cabucu", "Centro Praia do", "Centro Historic",
  "Centro Sitio Do", "Centro Do Praia", "Centro Acupe",
  "Centro Massarandupio", "Centronazare Do", "Centro Caboto",
  "Centro Lamarao", "Centro Barra Da", "Centro Geari",
  "Centro Alto Do", "Centro Pedras", "Centro Muribeca",
  "Centro Nova Po", "Centro Itapema", "Centro Mucunga",
  "Centro_ Aracas", "Centro Santo Am", "Centro Massaran",
  "Centro Monte Go", "Centro Aracas", "Centro Sede",
  "Centro Entronca", "Centro Saubara", "Centro Porto Do",
  "Centro - Moute Gordo", "Nova Vitoria Centro", "Sao Bras Centro",
  "Mirim Centro", "Centro B13", "Centro Caroba",
  "Centro De Subau", "Centro Caruacu", "Centro De Deus",
  "Oiteiro /Centro", "Centro Dorna", "Centro Pelourin",
  "Centro Calcadao", "Centro Industrial De", "Cabucu Centro",
  "Centro Sobradin", "Centro Apicum", "Aratu Centro",
  "CENTRO SUBAUMA", "Socorro Centro", "Centro - Politeama",
  "Centrosubauma", "Centro Parafuso", "Centro Do Conde",
  "Conde Centro", "Centro- Complexo Sol", "Centro/Cristo R",
  "Centro Campinas", "CENTRO - PALAME", "Muribeca Centro",
  "Centro / Major Tapio", "Caboto Centro", "Centro_Pojuca",
  "Centro industrial de aratu", "Centro Itanagra", "Apicum Centro",
  "Rua Direita Centro", "Centro Sinimbu", "Joanes Centro O",
  "Centro De Araca", "Centro Sitio No", "Centro Catu",
  "Centro / Polivalente", "Centro De Acupe", "Centro Pakera",
  "centro conde", "Centro -Parafuso", "Centro Juazeiro",
  "CENTRO ABASTEC.", "Centro Parque Jockey", "Ru Ananias De M Requiao Centro Saubara",
  "Centro Cl", "Baixio Centro S", "Centro De Abast",
  "CENTRO COMERCIAL SANTA CRUZ", "Centro Cabo Sul", "Centro Suape",
  "Centropenao", "Centro/Praia Do Forte", "Centro - Fonte Da Bica",
  "4A Av Centro Adminis", "Centro Madre", "Centro Praia Do Fort",
  "0Centro", "Cab (Centro Administ", "Centro, Depois Do Re",
  "Altamira Centro", "Centro Parque Joquey", "Centro De Sauba",
  "Centro Nova Sao", "Centro Camacari", "Centros",
  "Centro Cond Especiale", "Olaria/Centro", "Centro Comercial",
  "Centro Ao Lado Da Cr", "Centrocampo Grande", "Bairo Centro Pr",
  "Centro Madre De Deus", "Centro Depois Do Clu", "Sitio Centro",
  "Centro Cobó", "Centro Mirim", "Centro Mirin",
  "Centro De Madre", "Rua Nova Centro", "Centro Eletro Blindados",
  "imbassai centro", "Madre De Deus Centro",
];
const mainStatuses = [
  "Aguardando Descarregamento", "Aguardando Distribuição",
  "Distribuído", "Em Descarregamento",
];
const mainExcludedOccurrences = [
  "Aguardando Agendamento", "Avaria - Mercadoria descartada",
  "Cliente Destino não Recebe Pedido Parcial", "CT-e/RPS Retido devido Avaria - SYNC",
  "Cancelado pelo Cliente - SYNC", "Retido Devido Avaria",
  "Entrega Prejudicada por Horário/Falta de Tempo Hábil", "Avaria na origem",
];

function matchesItems(column: Prisma.Sql, values: string[]) {
  return sql`lower(trim(${column})) IN (SELECT lower(trim(item)) FROM unnest(${values}::text[]) item)`;
}
function excludeOccurrences(values: string[]) {
  return sql`(occurrence IS NULL OR NOT (${matchesItems(sql`occurrence`, values)}))`;
}

export function queueWhere(actor: Actor, f: SchedulingFilters) {
  const parts: Prisma.Sql[] = [];
  if (f.preset) parts.push(sql`upper(trim(unit)) IN ('SSA','SALVADOR - SSA')`);
  if (f.preset === 'dinamica') {
    parts.push(sql`control='LIBERADO' AND "customerId" IS NOT NULL`,
      matchesItems(sql`"logisticsStatus"`,mainStatuses), excludeOccurrences(mainExcludedOccurrences));
  } else if (f.preset === 'dinamica-des') {
    parts.push(matchesItems(sql`"logisticsStatus"`,['Aguardando Distribuição']));
  } else if (f.preset === 'dinamica-2') {
    // The selected pivot item is numeric zero in the abbreviated recipient cache.
    parts.push(sql`"recipientPivotValue" = '0'::jsonb AND ssa_search_text(trim(city))='simoes filho'`,
      matchesItems(sql`district`,simoesDistricts));
  }
  if (f.logisticsStatus) parts.push(matchesItems(sql`"logisticsStatus"`,f.logisticsStatus));
  if (f.excludeOccurrence) parts.push(excludeOccurrences(f.excludeOccurrence));
  for (const key of ["recipient","customerName","occurrence","sender","issueBranch","district","city","currentTrip","driver","trailer2","trailer3"] as const) {
    if (f[key]) parts.push(sql`strpos(ssa_search_text(${Prisma.raw('"'+key+'"')}),ssa_search_text(${f[key]})) > 0`);
  }
  if (f.control) parts.push(sql`control = ${f.control}`);
  if (f.invoice) parts.push(sql`(invoice = ${f.invoice} OR EXISTS (SELECT FROM logistics_document_invoices i
    WHERE i.document_id=documents.id AND i.invoice_number=${f.invoice}))`);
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
    else parts.push(sql`(strpos(ssa_search_text(concat_ws(' ',number,recipient,cnpj,"customerName","sourceUser",occurrence,unit,"sender","issueBranch","district","city","invoice","currentTrip","driver","trailer2","trailer3")),
      ssa_search_text(${f.q})) > 0 OR EXISTS (SELECT FROM logistics_document_invoices i WHERE i.document_id=documents.id AND i.invoice_number=${f.q}) OR strpos(upper(translate(cnpj,'./-','')), nullif(upper(translate(${f.q},'./-','')),'')) > 0)`);
  }
  return parts.length ? sql`WHERE ${Prisma.join(parts, ' AND ')}` : Prisma.empty;
}

export function queueOrder(f: SchedulingFilters) {
  // Both identifier and direction come from closed enums.
  const column = f.sort === 'type' ? sql`CASE type WHEN 'CTE' THEN 0 WHEN 'RPS' THEN 1 WHEN 'OTHER' THEN 2 ELSE 3 END`
    : Prisma.raw('"' + f.sort + '"');
  return sql`ORDER BY ${column} ${Prisma.raw(f.direction)} NULLS LAST, number, id`;
}
