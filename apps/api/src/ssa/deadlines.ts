import { Prisma } from '@prisma/client';
import { BadRequestException } from '@nestjs/common';
const sql = Prisma.sql;
export const bahiaDay = (at = new Date()) => new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bahia',year:'numeric',month:'2-digit',day:'2-digit'}).format(at);
export function checkedDay(value: unknown) {
  const day = String(value || bahiaDay());
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0,10)!==day)
    throw new BadRequestException('Data operacional inválida.');
  return day;
}
export function paging(q: any) {
  const integer = (v: unknown, fallback: number, max: number) => {
    const n = Number(v || fallback);
    if (!Number.isInteger(n) || n < 1 || n > max) throw new BadRequestException('Paginação inválida.');
    return n;
  };
  return {page:integer(q.page,1,10000000),pageSize:integer(q.pageSize,40,200)};
}
export function horizonOf(v: unknown) {
  const n=Number(v || process.env.OPERATIONAL_DEADLINE_LOOKAHEAD_DAYS || 7);
  if (![3,7,15,30].includes(n)) throw new BadRequestException('Horizonte deve ser 3, 7, 15 ou 30 dias.');
  return n;
}
export const stageLabel=sql`CASE stage WHEN 'arrived' THEN 'Aguardando descarregamento' WHEN 'assigned' THEN 'Doca atribuída' WHEN 'positioned' THEN 'Em posicionamento' WHEN 'unloading' THEN 'Em descarregamento' WHEN 'paused' THEN 'Descarga pausada' WHEN 'finished' THEN 'Aguardando conferência' WHEN 'checking' THEN 'Em conferência' WHEN 'released' THEN 'Carreta liberada' END`;
export function facts(branchId: string, day: string, horizon: number, mode: unknown='updated') {
  if(!['updated','original','comparison'].includes(String(mode)))throw new BadRequestException('Referência de prazo inválida.');
  const selected=mode==='original'?sql`nullif(data->>'W','')`:sql`due`;
  return sql`WITH dated AS (SELECT f.*,coalesce(procedure.scheduling_required, CASE WHEN upper(procedure.agenda_source->>'requirement')='OBRIGATÓRIO' THEN true END) AS "requiresAppointment",coalesce(vehicle_rules.lookup->>regexp_replace(upper(f.data->>'BG'),'[- ]','','g'),catalog.vehicles->>regexp_replace(upper(f.data->>'BG'),'[- ]','','g')) AS "vehicleBase",coalesce(customer_rule.cargo,catalog.cargo->>regexp_replace(f.data->>'O','[^0-9]','','g'),catalog.cargo->>regexp_replace(f.data->>'Q','[^0-9]','','g'),catalog.cargo->>regexp_replace(f.data->>'M','[^0-9]','','g')) AS cargo,coalesce(customer_rule.channel,nullif(procedure.agenda_source->>'channel','')) AS channel,customer_rule.operation,CASE WHEN NOT delivered THEN customer_rule.priority END AS "customerRulePriority",CASE WHEN NOT delivered THEN customer_rule.reason END AS "customerRuleReason",${selected} AS selected_due,left(${selected},10)::date-${day}::date AS days,
    ${stageLabel} AS "localStatus" FROM ssa_document_facts f
    LEFT JOIN ssa_customer_procedures procedure ON procedure.branch_id=f.branch_id
      AND procedure.cnpj=regexp_replace(f.data->>'O','[^0-9]','','g')
    LEFT JOIN (SELECT value->'cargo' cargo,value->'vehicles' vehicles FROM system_settings WHERE key=${'ssa-warehouse-catalog:'+branchId}) catalog ON true
    CROSS JOIN (SELECT jsonb_object_agg(v->>'plate',v->>'base') lookup FROM system_settings s CROSS JOIN LATERAL jsonb_array_elements(s.value->'vehicles') v WHERE s.key=${'ssa-rules:'+branchId}) vehicle_rules
    CROSS JOIN (SELECT jsonb_object_agg((r->>'party')||':'||(r->>'document'),r) lookup
      FROM system_settings s CROSS JOIN LATERAL jsonb_array_elements(s.value->'customerPriorities') r
      WHERE s.key=${'ssa-rules:'+branchId} AND r->>'active'='true') rules
    LEFT JOIN LATERAL(SELECT min(r->>'priority') priority,
      (array_agg(r->>'reason' ORDER BY r->>'priority',r->>'reason'))[1] reason,
      (array_agg(r->>'cargo' ORDER BY rank) FILTER (WHERE nullif(r->>'cargo','') IS NOT NULL))[1] cargo,
      (array_agg(r->>'channel' ORDER BY rank) FILTER (WHERE nullif(r->>'channel','') IS NOT NULL))[1] channel,
      (array_agg(r->>'operation' ORDER BY rank) FILTER (WHERE nullif(r->>'operation','') IS NOT NULL))[1] operation
      FROM (VALUES (1,'recipient:','O'),(2,'receiver:','Q'),(3,'sender:','M'),(4,'payer:','J')) party(rank,prefix,column_name)
      CROSS JOIN LATERAL (SELECT rules.lookup->(prefix||regexp_replace(f.data->>column_name,'[^0-9]','','g')) r) matched
      WHERE r IS NOT NULL) customer_rule ON rules.lookup IS NOT NULL
    WHERE f.branch_id=${branchId}::uuid),
  facts AS (SELECT dated.*,
   CASE WHEN delivered THEN 'delivered' WHEN days IS NULL THEN 'none' WHEN days<0 THEN 'overdue'
        WHEN days<=${horizon} THEN concat('d',days) ELSE 'other' END AS bucket,
   coalesce(override_priority,CASE WHEN NOT coalesce((SELECT (value->>'priorityEnabled')::boolean FROM system_settings WHERE key=${'ssa:'+branchId}),${process.env.OPERATIONAL_PRIORITY_ENABLED!=='false'}) THEN CASE WHEN delivered THEN 'P4' ELSE 'P3' END ELSE least("customerRulePriority",CASE WHEN delivered THEN 'P4' WHEN days<0 THEN 'P0'
     WHEN days<=1 THEN 'P1'
     WHEN days<=3 OR occurrence ~* 'avaria|retida|falta com busca' THEN 'P2'
     WHEN days<=7 OR days IS NULL THEN 'P3' ELSE 'P4' END) END) AS priority
   FROM dated)`;
}
const open = sql`NOT delivered AND NOT missing AND NOT historical_only`;
export const filters:Record<string,Prisma.Sql> = {
  open,cte:sql`type='CT-e'`,rps:sql`type='RPS'`,overdue:sql`days<0`,today:sql`days=0`,
  tomorrow:sql`days=1`,next3:sql`days BETWEEN 1 AND 3`,next7:sql`days BETWEEN 1 AND 7`,
  noStatus:sql`nullif(trim(status),'') IS NULL`,noDeadline:sql`days IS NULL`,changed:sql`data->>'W' IS DISTINCT FROM data->>'X' AND nullif(data->>'X','') IS NOT NULL`,
  occurrence:sql`occurrence IS NOT NULL`,scheduling:sql`(scheduling OR "requiresAppointment" IS TRUE)`,
  ssa:sql`branch ~* '(^SSA$|[-–—] *SSA$)'`,otherBranch:sql`branch !~* '(^SSA$|[-–—] *SSA$)'`,
  transfer:sql`status='Em Transferência' AND stage IS NULL`,waiting:sql`stage IN ('arrived','assigned','positioned') OR (stage IS NULL AND status='Aguardando Descarregamento')`,
  unloading:sql`stage IN ('unloading','paused') OR (stage IS NULL AND status='Em Descarregamento')`,
  distribution:sql`status='Aguardando Distribuição'`, scheduled:sql`scheduled IS NOT NULL`,
  check:sql`stage IN ('finished','checking')`,
  redistribution:sql`status='Aguardando Redistribuição'`,
  scheduledDistribution:sql`status='Aguardando Distribuição Agendada'`,
  pending:sql`status='Pendente'`,onRoute:sql`status IN ('Distribuído','Em Distribuição')`,
  physicalUnknown:sql`physical='Presença física sem confirmação'`,
  warehouse:sql`branch ~* '(^SSA$|[-–—] *SSA$)' OR stage IS NOT NULL`,
  critical:sql`priority IN ('P0','P1')`,missing:sql`missing`,unassigned:sql`assignee_id IS NULL`,
  inTreatment:sql`treatment IS NOT NULL AND treatment<>'resolved'`,resolved:sql`treatment='resolved'`,
  discrepancy:sql`EXISTS(SELECT 1 FROM ssa_manifest m JOIN ssa_discrepancies x USING(branch_id,trip) WHERE m.document_id=facts.id)`,
};
export function latestBennerPublication(branch:Prisma.Sql) {
  return sql`SELECT id,reference_at,published_at FROM data_import_batches
    WHERE branch_id=${branch} AND status='PUBLISHED' AND mode<>'historical'
    ORDER BY reference_at DESC,published_at DESC NULLS LAST,id DESC LIMIT 1`;
}

export function conditions(q:any,publicationId?:string|null) {
  const and:Prisma.Sql[]=[];
  if(q.importScope==='latest'){
    const batch=publicationId===undefined
      ?sql`(SELECT id FROM (${latestBennerPublication(sql`facts.branch_id`)}) latest)`
      :sql`${publicationId}::uuid`;
    and.push(sql`id IN (SELECT document_id FROM logistics_document_observations WHERE NOT missing AND batch_id=${batch})`);
  }
  if(q.reportDeadline){
    // The workbook's Prazo column uses the original delivery forecast (Benner W).
    const days=sql`left(nullif(data->>'W',''),10)::date-${bahiaDay()}::date`;
    const windows:Record<string,Prisma.Sql>={current:sql`${days}>=0`,today:sql`${days}=0`,tomorrow:sql`${days}=1`,later:sql`${days}>1`,overdue:sql`coalesce(${days}<0,true)`};
    if(!Object.hasOwn(windows,q.reportDeadline))throw new BadRequestException('Prazo do relatório inválido.');
    and.push(windows[q.reportDeadline]);
  }
  if(q.currentBranches){
    let branches:unknown;
    try { branches=JSON.parse(String(q.currentBranches)); } catch { throw new BadRequestException('Seleção de filiais inválida.'); }
    if(!Array.isArray(branches)||branches.length>200||branches.some(v=>typeof v!=='string'||v.length>240))throw new BadRequestException('Seleção de filiais inválida.');
    if(branches.length)and.push(sql`coalesce(branch,'')=ANY(${branches}::text[])`);
  }
  if(q.noServiceRegion==='1')and.push(sql`nullif(trim(data->>'BA'),'') IS NULL`);
  else if(q.serviceRegion)and.push(sql`data->>'BA'=${String(q.serviceRegion)}`);
  if(q.warehouseDeadline){
    const windows:Record<string,Prisma.Sql>={overdue:sql`days<0`,none:sql`days IS NULL`,d0:sql`days=0`,d1:sql`days=1`,d2:sql`days=2`,d3:sql`days=3`};
    if(!Object.hasOwn(windows,q.warehouseDeadline))throw new BadRequestException('Seleção de prazo inválida.');
    and.push(windows[q.warehouseDeadline]);
  }
  if(q.filter){
    if (!Object.hasOwn(filters,q.filter)) throw new BadRequestException('Filtro de documentos inválido.');
    if(q.filter==='missing')and.push(sql`missing OR historical_only`);
    else and.push(open,sql`(${filters[q.filter]})`);
  }
  if(q.trip) {and.push(sql`trip=${String(q.trip)}`);if(q.includeDelivered!=='true')and.push(open);}
  if(q.bucket) and.push(sql`bucket=${String(q.bucket)}`);
  if(q.dueDate)and.push(sql`left(selected_due,10)::date=${checkedDay(q.dueDate)}::date`);
  if(q.dueBefore)and.push(sql`left(selected_due,10)::date<${checkedDay(q.dueBefore)}::date`);
  if(q.dueAfter)and.push(sql`left(selected_due,10)::date>${checkedDay(q.dueAfter)}::date`);
  if(q.dueFrom)and.push(sql`left(selected_due,10)::date>=${checkedDay(q.dueFrom)}::date`);
  if(q.dueTo)and.push(sql`left(selected_due,10)::date<=${checkedDay(q.dueTo)}::date`);
  if(q.outsideFrom&&q.outsideTo)and.push(sql`left(selected_due,10)::date NOT BETWEEN ${checkedDay(q.outsideFrom)}::date AND ${checkedDay(q.outsideTo)}::date`);
  if(q.sliceFrom)and.push(sql`left(selected_due,10)::date>=${checkedDay(q.sliceFrom)}::date`);
  if(q.sliceTo)and.push(sql`left(selected_due,10)::date<=${checkedDay(q.sliceTo)}::date`);
  if(q.sliceDates||q.exceptDates){
    const dates=String(q.sliceDates||q.exceptDates).split(',');
    if(dates.length>366)throw new BadRequestException('Selecione até 366 datas.');
    const predicate=sql`left(selected_due,10)=ANY(${dates.map(checkedDay)}::text[])`;
    and.push(q.sliceDates?predicate:sql`NOT (${predicate})`);
  }
  if(q.vehicleBase)and.push(sql`"vehicleBase"=${String(q.vehicleBase)}`);
  if(q.cargo)and.push(sql`cargo=${String(q.cargo)}`);
  if(q.channel)and.push(sql`channel=${String(q.channel)}`);
  if(q.operation)and.push(sql`operation=${String(q.operation)}`);
  if(q.measureType)and.push(sql`type=${String(q.measureType)}`);
  if(q.measureFilter==='scheduled')and.push(sql`scheduled IS NOT NULL`);
  if(q.measureFilter==='critical')and.push(sql`priority IN ('P0','P1')`);
  if(q.dueDates){
    const dates=String(q.dueDates).split(',');
    if(dates.length>366)throw new BadRequestException('Selecione até 366 datas.');
    and.push(sql`left(selected_due,10)=ANY(${dates.map(checkedDay)}::text[])`);
  }
 if(q.documentLookup){
  if(typeof q.documentLookup!=='string'||q.documentLookup.length>150)throw new BadRequestException('Número de documento inválido.');
  const term=q.documentLookup.trim();
  and.push(sql`(number=${term} OR data->>'AJ'=${term} OR data->>'BK'=${term}
    OR id IN (SELECT document_id FROM logistics_document_invoices WHERE invoice_number=${term}))`);
 }
  if(q.documentNumber)and.push(sql`number ILIKE ${'%'+String(q.documentNumber).slice(0,100)+'%'}`);
  if(q.occurrenceText)and.push(sql`occurrence ILIKE ${'%'+String(q.occurrenceText).slice(0,150)+'%'}`);
  if(q.appointment==='confirmed')and.push(sql`scheduled IS NOT NULL`);
  if(q.appointment==='pending')and.push(sql`(scheduling OR "requiresAppointment" IS TRUE)`);
  if(q.appointment==='none')and.push(sql`NOT scheduling AND "requiresAppointment" IS NOT TRUE`);
  if(q.withVolumes==='true')and.push(sql`volumes>0`);
  if(q.priority)and.push(sql`priority=${String(q.priority)}`);
  if(q.treatment){
    const treatments=['none','analysis','awaiting_unloading','awaiting_branch','active','resolved'];
    if(!treatments.includes(String(q.treatment)))throw new BadRequestException('Tratamento de documentos inválido.');
    if(q.treatment==='none')and.push(sql`treatment IS NULL`);
    else if(q.treatment==='active')and.push(sql`treatment IN ('awaiting_appointment','awaiting_client','awaiting_resolution','action_taken')`);
    else and.push(sql`treatment=${String(q.treatment)}`);
  }
  if(q.otherStatuses){
    let leaders:unknown;
    try { leaders=JSON.parse(String(q.otherStatuses)); } catch { throw new BadRequestException('Seleção de status inválida.'); }
    if(!Array.isArray(leaders)||leaders.length!==5||leaders.some(value=>typeof value!=='string'))throw new BadRequestException('Seleção de status inválida.');
    and.push(sql`coalesce(status,'') NOT IN (${Prisma.join(leaders)})`);
  }
  if(q.status) and.push(sql`status=${String(q.status)}`);
  if(q.branch) and.push(sql`branch=${String(q.branch)}`);
  if(q.type) and.push(sql`type=${String(q.type)}`);
  if(q.distributionScope==='1')and.push(sql`status IN ('Distribuído','Em Trânsito','Aguardando Distribuição','Aguardando Redistribuição','Aguardando Distribuição Agendada','Aguardando Redistribuição Agendada')`);
  if(q.distributionDriver!==undefined)and.push(sql`coalesce(nullif(data->>'AY',''),nullif(data->>'BD',''),'Não informado')=${String(q.distributionDriver)}`);
  if(q.distributionVehicle!==undefined)and.push(sql`coalesce(data->>'AX','')=${String(q.distributionVehicle)}`);
  if(q.distributionRegion!==undefined)and.push(sql`coalesce(data->>'BA','')=${String(q.distributionRegion)}`);
  if(q.distributionTrip!==undefined)and.push(sql`coalesce(trip,'')=${String(q.distributionTrip)}`);
  for(const [key,column] of [['driver','BD'],['tractor','BC'],['line','BF'],['origin','C'],['destination','U'],['client','N'],['epp','K'],['payer','I'],['sender','L'],['receiver','P'],['city','S'],['neighborhood','R'],['uf','T'],['region','BA']] as const){
    if(q[key]&&['client','sender','payer','receiver'].includes(key)&&q[key+'Exact']==='1')and.push(sql`data->>${column}=${String(q[key])}`);
    else if(q[key])and.push(sql`data->>${column} ILIKE ${'%'+String(q[key]).slice(0,150)+'%'}`);
  }
  if(q.trailer)and.push(sql`concat_ws(' ',data->>'BG',data->>'BH') ILIKE ${'%'+String(q.trailer).slice(0,150)+'%'}`);
  if(q.vehicle)and.push(sql`concat_ws(' ',data->>'BC',data->>'BG',data->>'BH') ILIKE ${'%'+String(q.vehicle).slice(0,150)+'%'}`);
  for(const [key,column] of [['delivery','Y'],['arrival','BE']] as const){
    if(q[key+'From'])and.push(sql`left(data->>${column},10)::date>=${checkedDay(q[key+'From'])}::date`);
    if(q[key+'To'])and.push(sql`left(data->>${column},10)::date<=${checkedDay(q[key+'To'])}::date`);
  }
  for(const [key,column] of [['weight','AG'],['volumes','AI']] as const){
    for(const bound of ['Min','Max']){
      const value=q[key+bound];if(value==null||value==='')continue;
      if(!/^\d+(?:\.\d+)?$/.test(String(value))||!Number.isFinite(Number(value)))throw new BadRequestException('Limite de peso ou volumes inválido.');
      and.push(bound==='Min'?sql`(data->>${column})::numeric>=${String(value)}::numeric`:sql`(data->>${column})::numeric<=${String(value)}::numeric`);
    }
  }
  if(q.from)and.push(sql`left(data->>'V',10)::date>=${checkedDay(q.from)}::date`);
  if(q.to)and.push(sql`left(data->>'V',10)::date<=${checkedDay(q.to)}::date`);
  if(q.clientCnpj) and.push(sql`regexp_replace(data->>'O','[^0-9]','','g')=${String(q.clientCnpj).replace(/\D/g,'')}`);
  if(q.id){if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(q.id)))throw new BadRequestException('Documento inválido.');and.push(sql`id=${String(q.id)}::uuid`);}
  if(q.q) and.push(sql`(id IN (SELECT document_id FROM logistics_document_invoices WHERE invoice_number=${String(q.q).trim()}) OR concat_ws(' ',number,trip,data->>'AJ',data->>'BC',data->>'BG',data->>'BH',branch,data->>'N') ILIKE ${'%'+String(q.q).slice(0,150)+'%'})`);
  return and.length ? sql`WHERE ${Prisma.join(and,' AND ')}` : Prisma.empty;
}
export const appointmentNote=sql`CASE WHEN occurrence ~* 'agend|entrega[[:space:]]+programada' THEN trim(occurrence)
 WHEN "requiresAppointment" IS TRUE THEN 'Agendamento obrigatório' END`;
export const documentColumns=sql`${appointmentNote} AS "appointmentNote",data->>'BA' AS region,"requiresAppointment","vehicleBase",cargo,channel,operation,id,number,series,type,status,"localStatus",branch,trip,selected_due AS due,data->>'W' AS "originalDue",data->>'X' AS "currentDue",coalesce((SELECT string_agg(DISTINCT i.invoice_number, ', ' ORDER BY i.invoice_number) FROM logistics_document_invoices i WHERE i.document_id=facts.id),data->>'AJ') AS invoice,data->>'N' AS customer,data->>'S' AS city,data->>'R' AS neighborhood,scheduled,assignee_id AS "assigneeId",treatment,bucket,volumes,weight::float8,occurrence,priority,"customerRulePriority","customerRuleReason",physical,missing,days,
 nullif(trim(data->>'BG'),'') AS "trailer1",nullif(trim(data->>'BH'),'') AS "trailer2",nullif(trim(data->>'L'),'') AS sender,data->>'N' AS recipient,data->>'X' AS "updatedDue",
 CASE WHEN NOT delivered AND selected_due ~ 'T[0-9]{2}:[0-9]{2}' AND substring(selected_due,12,8)<>'00:00:00' THEN
   CASE WHEN (selected_due::timestamp AT TIME ZONE 'America/Bahia')<now() THEN 'Horário de prazo ultrapassado'
    WHEN (selected_due::timestamp AT TIME ZONE 'America/Bahia')<=now()+interval '2 hours' THEN 'Prazo vence em até duas horas' ELSE 'Prazo com horário definido' END ELSE NULL END AS "hourlyCriticality",
 CASE WHEN override_priority IS NOT NULL THEN concat_ws(' · ','Prioridade definida manualmente',nullif(override_reason,''))
 ELSE nullif(concat_ws(' · ',
   CASE WHEN priority="customerRulePriority" THEN concat_ws(': ','Regra do cliente',nullif("customerRuleReason",'')) END,
   CASE WHEN priority='P0' AND days<0 THEN 'Prazo de entrega vencido'
        WHEN priority='P1' AND days=0 THEN 'Entrega prevista para hoje'
        WHEN priority='P1' AND days=1 THEN 'Entrega prevista para amanhã' END),'') END AS "priorityExplanation",
 override_reason AS "priorityReason",data->>'A' AS "originalSituation",CASE WHEN selected_due IS NULL THEN 'Sem prazo' WHEN nullif(data->>'X','') IS NULL OR selected_due IS DISTINCT FROM nullif(data->>'X','') THEN 'Original' ELSE 'Atual' END AS "deadlineSource",
 CASE WHEN delivered THEN 'Entrega confirmada' WHEN days IS NULL THEN 'Sem prazo' WHEN days<0 THEN 'Vencido' WHEN days=0 THEN 'Vence hoje' WHEN days=1 THEN 'Vence amanhã' WHEN days IN (2,3) THEN concat('Vence em ',days,' dias') WHEN days<=7 THEN 'Vence entre quatro e sete dias' ELSE 'Vence após sete dias' END AS "deadlineStatus",
 CASE WHEN NOT delivered AND days IS NOT NULL AND data->>'A' IN ('Em Aberto no Prazo','Em Aberto em Atraso') THEN (days<0)<>(data->>'A'='Em Aberto em Atraso') ELSE false END AS "deadlineDivergence",reference_at AS "referenceAt",updated_at AS "updatedAt"`;

