import {unshippedPolicy} from './unshipped-policy';
import {Prisma} from '@prisma/client';
import {type Actor} from '../access';
import {db} from '../db';

const closed=Prisma.sql`state IN ('Resolvida','Resolvido','Justificado')`;
const metrics={
  sumVolumes:Prisma.sql`present AND payload->>'volume_count' IS NOT NULL`,sumWeight:Prisma.sql`present AND payload->>'weight' IS NOT NULL`,sumValue:Prisma.sql`present AND payload->>'total_value' IS NOT NULL`,sumFreight:Prisma.sql`present AND payload->>'freight_value' IS NOT NULL`,
  current:Prisma.sql`present`, cte:Prisma.sql`present AND upper(payload->>'document_type') IN ('CT-E','CTE')`,
  rps:Prisma.sql`present AND upper(payload->>'document_type')='RPS'`,
  transfer:Prisma.sql`present AND lower(payload->>'document_status')='aguardando transferência'`,
  travel:Prisma.sql`present AND lower(payload->>'document_status')='aguardando viagem'`,
  delayed:Prisma.sql`present AND 'AUD005'=ANY(rules)`, noRoute:Prisma.sql`present AND ('AUD006'=ANY(rules) OR 'AUD007'=ANY(rules))`,
  noDestination:Prisma.sql`present AND 'AUD008'=ANY(rules)`,
  matched:Prisma.sql`present AND matches=1`, unmatched:Prisma.sql`present AND matches=0`, ambiguous:Prisma.sql`present AND matches>1`,
  staleComplement:Prisma.sql`present AND matches=1 AND reference_at IS NOT NULL AND payload->>'last_movement_at' IS NOT NULL AND reference_at < ((payload->>'last_movement_at')::timestamp AT TIME ZONE 'America/Bahia')`,
  searching:Prisma.sql`present AND state='Em busca física'`, located:Prisma.sql`present AND physical_state='Localizada'`,
  partial:Prisma.sql`present AND physical_state='Localizada parcialmente'`, missing:Prisma.sql`present AND physical_state='Não localizada'`,
  pending:Prisma.sql`present AND (${closed}) IS NOT TRUE`,
  overdue:Prisma.sql`present AND (${closed}) IS NOT TRUE AND nullif(context->>'due','')::date < (now() AT TIME ZONE 'America/Bahia')::date`,
  auditing:Prisma.sql`present AND state='Encaminhada para auditoria'`, resolved:closed,
  absent:Prisma.sql`NOT present`, recurrent:Prisma.sql`present AND recurrent`,
};
export async function unshippedCases(actor:Actor,tab:string,page:number,filters:Record<string,string>){
  const sensitive=['ADMIN','SUPERADMIN','SUPERVISOR'].includes(actor.role);
  const policy=await unshippedPolicy(actor);
  const clock=Prisma.sql`now() AT TIME ZONE 'America/Bahia'`;
  const criteria=[
    Prisma.sql`(payload->>'source_delay_days')::int>0`,
    Prisma.sql`coalesce(operational->>'X',payload->>'expected_delivery_at')::timestamp<=${clock}+make_interval(hours=>${policy.deadlineHours}::int)`,
    Prisma.sql`(payload->>'last_movement_at')::timestamp < ${clock}-make_interval(hours=>${policy.movementHours}::int)`,
    Prisma.sql`first_seen<now()-make_interval(days=>${policy.ageDays}::int)`,Prisma.sql`physical_state='Não localizada'`,
    Prisma.sql`operational->>'AL' ILIKE '%falta%'`,Prisma.sql`(physical->>'missing')::int>0`,metrics.overdue,Prisma.sql`recurrent`,
  ];
  if(sensitive&&policy.valueThreshold!=null)criteria.push(Prisma.sql`(payload->>'total_value')::numeric>=${policy.valueThreshold}::numeric`);
  const score=Prisma.join(criteria.map(c=>Prisma.sql`CASE WHEN ${c} THEN 1 ELSE 0 END`),' + ');
  const parts=[Prisma.sql`branch_id=${actor.branchId}::uuid`];
  const fields:Record<string,Prisma.Sql>={
    document:Prisma.sql`payload->>'document_number'`,branch:Prisma.sql`payload->>'current_branch'`,
    series:Prisma.sql`payload->>'document_series'`,type:Prisma.sql`payload->>'document_type'`,status:Prisma.sql`payload->>'document_status'`,
    responsible:Prisma.sql`context->>'delegateName'`,state:Prisma.sql`coalesce(state,'Pendente de análise')`,
    occurrence:Prisma.sql`operational->>'AL'`,trip:Prisma.sql`operational->>'AW'`,tripCurrent:Prisma.sql`operational->>'BB'`,
    classification:Prisma.sql`operational->>'AO'`,
    destination:Prisma.sql`payload->>'destination_branch'`,
    ...(sensitive?{invoice:Prisma.sql`payload->>'invoice_numbers'`,sender:Prisma.sql`payload->>'sender_name'`,recipient:Prisma.sql`payload->>'recipient_name'`,modified:Prisma.sql`operational->>'BL'`,created:Prisma.sql`operational->>'BM'`,owner:Prisma.sql`operational->>'AN'`,branchCurrent:Prisma.sql`operational->>'AE'`}:{}),
  };
  for(const [key,expression] of Object.entries(fields)){
    const term=String(filters[key]||'').trim().slice(0,150);
    if(term)parts.push(Prisma.sql`position(lower(${term}) in lower(${expression}))>0`);
  }
  if(/^\d{4}-\d{2}-\d{2}$/.test(filters.date||''))parts.push(Prisma.sql`left(operational->>'AM',10)=${filters.date}`);
  const scope=Prisma.sql`FROM ssa_unshipped_cases WHERE ${Prisma.join(parts,' AND ')}`;
  const availableMetrics=Object.entries(metrics).filter(([k])=>sensitive||!['sumFreight','sumValue'].includes(k));
  const sums=availableMetrics.map(([key,condition])=>Prisma.sql`count(*) FILTER(WHERE ${condition})::int AS ${Prisma.raw('"'+key+'"')}`);
  const [summary]=await db.$queryRaw<any[]>(Prisma.sql`SELECT ${Prisma.join(sums)},
    sum((payload->>'volume_count')::numeric) FILTER(WHERE present)::text AS volumes,
    sum((payload->>'weight')::numeric) FILTER(WHERE present)::text AS weight
    ${sensitive?Prisma.sql`,sum((payload->>'total_value')::numeric) FILTER(WHERE present)::text AS value,
      sum((payload->>'freight_value')::numeric) FILTER(WHERE present)::text AS freight`:Prisma.empty} ${scope}`);
  const condition=availableMetrics.some(([k])=>k===filters.metric)?metrics[filters.metric as keyof typeof metrics]:
    tab==='history'?Prisma.sql`(NOT present OR recurrent OR ${closed})`:metrics.current;
  const where=Prisma.sql`${scope} AND (${condition})`;
  const [selection]=await db.$queryRaw<{total:number;volumes:string|null;cargo_value?:string|null}[]>(Prisma.sql`
    SELECT count(*)::int AS total,sum((payload->>'volume_count')::numeric)::text AS volumes
    ${sensitive?Prisma.sql`,sum((payload->>'total_value')::numeric)::text AS cargo_value`:Prisma.empty} ${where}`);
  const items=await db.$queryRaw<any[]>(Prisma.sql`SELECT run_id,line,payload->>'document_number' AS number,payload->>'document_type' AS type,
    payload->>'document_series' AS series,payload->>'volume_count' AS volumes,payload->>'current_branch' AS branch,
    payload->>'issued_at' AS issued_at,
    (now() AT TIME ZONE 'America/Bahia')::date-(payload->>'issued_at')::timestamp::date AS emission_days,
    (now() AT TIME ZONE 'America/Bahia')::date-(payload->>'last_movement_at')::timestamp::date AS movement_days,
    payload->>'document_status' AS status,payload->>'destination_branch' AS destination,
    payload->>'last_transfer_at' AS transfer,operational->>'AE' AS operational_branch,
    operational->>'AD' AS operational_status,operational->>'AI' AS operational_volumes,
    operational->>'BB' AS trip,operational->>'AW' AS trip_number,operational->>'AL' AS occurrence,
    operational->>'AM' AS occurrence_at,operational->>'AO' AS classification,
    ${sensitive?Prisma.sql`payload->>'invoice_numbers' AS invoice_numbers,payload->>'sender_name' AS sender_name,payload->>'recipient_name' AS recipient_name,payload->>'total_value' AS cargo_value,operational->>'AN' AS owner,operational->>'BL' AS modified,operational->>'BM' AS created,`:Prisma.empty}
    matches,historical,reference_at,first_seen,last_seen,present,recurrent,state,note,assignee,context->>'priority' AS priority,
    context->>'due' AS due,context->>'delegateName' AS delegate,physical_state,physical->>'location' AS location,physical->>'located' AS located,
    confirmed_by,confirmed_at,recorded_at,(${score}) AS signals ${where}
    ORDER BY present DESC,(payload->>'issued_at')::timestamp ASC NULLS LAST,CASE context->>'priority' WHEN 'Urgente' THEN 0 WHEN 'Alta' THEN 1 ELSE 2 END,
    signals DESC,nullif(context->>'due','') NULLS LAST,(payload->>'source_delay_days')::int DESC NULLS LAST,document_key
    LIMIT 30 OFFSET ${(page-1)*30}`);
  const groups=tab==='overview'?await db.$queryRaw<any[]>(Prisma.sql`WITH selected AS (SELECT * ${where}) SELECT g.dimension,coalesce(nullif(g.label,''),'Não informado') AS label,count(*)::int AS documents,sum((payload->>'volume_count')::numeric)::text AS volumes FROM selected CROSS JOIN LATERAL (VALUES ('origin_branch',payload->>'origin_branch'),('destination_branch',payload->>'destination_branch'),('operational_route',payload->>'operational_route'),('document_status',payload->>'document_status'),('latest_occurrence',payload->>'latest_occurrence'),('document_type',payload->>'document_type'),('destination_state',payload->>'destination_state'),('destination_city',payload->>'destination_city'),('responsible',context->>'delegateName'),('reason',context->>'reason'),('physical',physical_state),('age',CASE WHEN last_seen-first_seen<interval '1 day' THEN 'Menos de 1 dia' WHEN last_seen-first_seen<interval '3 days' THEN '1 a 2 dias' WHEN last_seen-first_seen<interval '7 days' THEN '3 a 6 dias' ELSE '7 dias ou mais' END)) g(dimension,label) GROUP BY 1,2 ORDER BY 1,documents DESC,label`):[];
  return {items,...selection,summary,groups};
}
