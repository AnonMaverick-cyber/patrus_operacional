import { Prisma } from '@prisma/client';
import { audit } from '../ledger';
import { unshippedHeaders,normalizeUnshippedHeader } from './unshipped';
import { db } from '../db';
import { ensure } from '../validation';
import { type Actor } from '../access';
import { inspectUnshipped } from './unshipped';

export async function aliasSettings(branchId:string){
  const setting=await db.setting.findUnique({where:{key:'ssa-unshipped-aliases:'+branchId}});
  const stale=await db.setting.findUnique({where:{key:'ssa-unshipped-stale:'+branchId}});
  return {headers:unshippedHeaders,staleHours:Number(stale?.value)||48,aliases:(setting?.value||{}) as Record<string,string>};
}
export async function configureStaleHours(actor:Actor,hours:number){
  return db.$transaction(async tx=>{
    const key='ssa-unshipped-stale:'+actor.branchId;
    const old=await tx.setting.findUnique({where:{key}});
    await tx.setting.upsert({where:{key},create:{key,value:hours},update:{value:hours}});
    await audit(tx,actor,'CONFIGURE','unshipped-staleness',actor.branchId,{hours},old?.value);
    return {hours};
  });
}
export async function setUnshippedAlias(actor:Actor,source:string,target:string){
  ensure(!['__proto__','prototype','constructor'].includes(source.toLowerCase())&&(!target||unshippedHeaders.includes(target)),'Nome de coluna inválido.');
  ensure(!target||!unshippedHeaders.some(h=>normalizeUnshippedHeader(h)===normalizeUnshippedHeader(source)),'O nome informado já é um cabeçalho padrão.');
  source=normalizeUnshippedHeader(source);
  const key='ssa-unshipped-aliases:'+actor.branchId;
  return db.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
    const old=await tx.setting.findUnique({where:{key}});
    const aliases={...((old?.value||{}) as Record<string,string>)};
    if(target)aliases[source]=target;else delete aliases[source];
    await tx.setting.upsert({where:{key},create:{key,value:aliases},update:{value:aliases}});
    await audit(tx,actor,'CONFIGURE','unshipped-mapping',actor.branchId,{source,target});
    return {saved:true};
  });
}
export async function stageUnshipped(actor:Actor, filename:string, buffer:Buffer){
  const archive=await require('unzipper').Open.buffer(buffer);
  ensure(archive.files.length<5000 && archive.files.reduce((sum:number,e:{uncompressedSize:number})=>sum+e.uncompressedSize,0)<128*1024*1024,'A planilha expandida excede o limite.');
  const settings=await aliasSettings(actor.branchId);
  const {rows,report}=inspectUnshipped(buffer,settings.aliases);
  const detectedAt=Date.now();
  for(const row of rows){
    const date=row.values.last_movement_at;
    if(date && detectedAt-Date.parse(date+'-03:00')>settings.staleHours*3600000){
      row.rules.push('AUD012');report.audits.AUD012=(report.audits.AUD012||0)+1;
    }
  }
  return db.$transaction(async tx=>{
    const [previous]=await tx.$queryRaw<{id:string;report:any}[]>`SELECT id,report FROM ssa_unshipped_runs WHERE branch_id=${actor.branchId}::uuid AND published_at IS NOT NULL ORDER BY published_at DESC LIMIT 1`;
    const prior=new Map<string,any>((previous?.report.schema||[]).map((c:any)=>[c.normalized,c]));
    const schemaChanges=previous?report.schema.flatMap(c=>{
      const old=prior.get(c.normalized);
      if(!old)return [c.original+' · nova coluna'];
      const changes:string[]=[];
      if(!old.filled&&c.filled)changes.push(c.original+' · passou a ser preenchida');
      if(old.filled&&!c.filled)changes.push(c.original+' · ficou vazia');
      if(c.types.slice().sort().join()!==old.types.slice().sort().join())changes.push(c.original+' · tipos observados mudaram');
      return changes;
    }):[];
    for(const [key,c] of prior)if(!report.schema.some(s=>s.normalized===key))schemaChanges.push(c.original+' · coluna ausente');
    const domains=Object.fromEntries(['document_status','latest_occurrence','origin_branch','current_branch','destination_branch','operational_route','document_type'].map(field=>[field,[...new Set(rows.map(r=>r.values[field]).filter((v):v is string=>v!=null))].sort()]));
    const newValues=Object.fromEntries(Object.entries(domains).map(([field,values])=>[field,previous?.report.domains?values.filter(v=>!previous.report.domains[field]?.includes(v)):[]]));
    const quality={...report,staleHours:settings.staleHours,schemaChanges,newValues,domains,previousRun:previous?.id??null};
    const [run]=await tx.$queryRaw<{id:string;published_at:Date|null;report:any}[]>`INSERT INTO ssa_unshipped_runs(branch_id,actor_id,filename,hash,report)
      VALUES(${actor.branchId}::uuid,${actor.id}::uuid,${filename},${report.hash},${JSON.stringify(quality)}::jsonb)
      ON CONFLICT(branch_id,hash) DO UPDATE SET report=CASE WHEN ssa_unshipped_runs.published_at IS NULL THEN excluded.report ELSE ssa_unshipped_runs.report END RETURNING id,published_at,report`;
    if(run.published_at)return {id:run.id,...run.report};
    await tx.$executeRaw`DELETE FROM ssa_unshipped_rows WHERE run_id=${run.id}::uuid`;
    if(!report.errors.length){
      await tx.$executeRaw`INSERT INTO ssa_unshipped_rows(run_id,document_key,line,payload,raw_cells,rules)
        SELECT ${run.id}::uuid,r.key,r.line,r.values,r.raw,r.rules FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
        AS r(key text,line integer,values jsonb,raw jsonb,rules text[]) ON CONFLICT DO NOTHING`;
    }
    return {id:run.id,...quality};
  },{timeout:60000});
}

export async function publishUnshipped(actor:Actor,id:string,coverage:string){
  return db.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${actor.branchId+'unshipped'}))`;
    const [run]=await tx.$queryRaw<any[]>`SELECT * FROM ssa_unshipped_runs WHERE id=${id}::uuid AND branch_id=${actor.branchId}::uuid FOR UPDATE`;
    ensure(run&&!run.report.errors.length,'Prévia inválida.');
    if(run.published_at)return {id};
    const [previous]=await tx.$queryRaw<any[]>`SELECT * FROM ssa_unshipped_runs WHERE branch_id=${actor.branchId}::uuid AND published_at IS NOT NULL ORDER BY published_at DESC LIMIT 1`;
    ensure(!previous||previous.received_at<=run.received_at,'Já existe uma consulta mais recente.');
    ensure(!previous?.coverage||previous.coverage===coverage,'A cobertura informada difere da consulta ativa. Confira o período e os filtros no Benner.');
    const prior=previous?.id??null;
    await tx.$executeRaw`INSERT INTO ssa_unshipped_changes(run_id,document_key,kind,previous_run)
      SELECT ${id}::uuid,coalesce(n.document_key,p.document_key),
        CASE WHEN n.document_key IS NULL THEN 'absent' WHEN p.document_key IS NULL THEN 'new' ELSE 'changed' END,${prior}::uuid
      FROM (SELECT * FROM ssa_unshipped_rows WHERE run_id=${id}::uuid) n
      FULL JOIN (SELECT * FROM ssa_unshipped_rows WHERE run_id=${prior}::uuid) p USING(document_key)
      WHERE n.payload IS DISTINCT FROM p.payload OR n.raw_cells IS DISTINCT FROM p.raw_cells`;
    const [delta]=await tx.$queryRaw<any[]>`WITH changes AS (
      SELECT p.payload AS old,n.payload AS current,p.rules AS old_rules,n.rules AS new_rules
      FROM (SELECT * FROM ssa_unshipped_rows WHERE run_id=${prior}::uuid) p FULL JOIN
           (SELECT * FROM ssa_unshipped_rows WHERE run_id=${id}::uuid) n USING(document_key))
      SELECT count(*) FILTER(WHERE old IS NOT NULL)::int AS previous_documents,
        count(*) FILTER(WHERE current IS NOT NULL)::int AS current_documents,
        count(*) FILTER(WHERE old IS NOT NULL AND current IS NOT NULL AND old->>'document_status' IS DISTINCT FROM current->>'document_status')::int AS status_changes,
        count(*) FILTER(WHERE old IS NOT NULL AND current IS NOT NULL AND old->>'latest_occurrence' IS DISTINCT FROM current->>'latest_occurrence')::int AS occurrence_changes,
        count(*) FILTER(WHERE old IS NOT NULL AND current IS NOT NULL AND old->>'current_branch' IS DISTINCT FROM current->>'current_branch')::int AS branch_changes,
        count(*) FILTER(WHERE old IS NOT NULL AND current IS NOT NULL AND old->>'operational_route' IS DISTINCT FROM current->>'operational_route')::int AS route_changes,
        count(*) FILTER(WHERE (current->>'source_delay_days')::int>(old->>'source_delay_days')::int)::int AS increased_delay
      FROM changes`;
    await tx.$executeRaw`UPDATE ssa_unshipped_runs SET published_at=clock_timestamp(),published_by=${actor.id}::uuid,coverage=${coverage},
      comparison=(SELECT coalesce(jsonb_object_agg(kind,n),'{}') FROM (SELECT kind,count(*) n FROM ssa_unshipped_changes WHERE run_id=${id}::uuid GROUP BY kind) grouped) || ${JSON.stringify(delta)}::jsonb
      WHERE id=${id}::uuid`;
    return {id};
  });
}

export async function readUnshipped(actor:Actor,search:string,page:number,rule:string,filters:Record<string,unknown>={}){
  const [run]=await db.$queryRaw<any[]>`SELECT id,filename,published_at,report,comparison,coverage FROM ssa_unshipped_runs WHERE branch_id=${actor.branchId}::uuid AND published_at IS NOT NULL ORDER BY published_at DESC LIMIT 1`;
  if(!run)return null;
  const financial=['ADMIN','SUPERADMIN','SUPERVISOR'].includes(actor.role);
  const parts=[Prisma.sql`run_id=${run.id}::uuid`];
  if(rule)parts.push(Prisma.sql`${rule}=ANY(rules)`);
  if(search)parts.push(Prisma.sql`position(lower(${search}) in lower(concat_ws(' ',payload->>'document_number',payload->>'document_series',payload->>'current_branch',payload->>'operational_route',payload->>'document_status')))>0`);
  const textFilters=['document_number','document_series','document_type','document_status','latest_occurrence','origin_branch','current_branch','destination_branch','destination_city','destination_state','operational_route','label_route'];
  if(financial)textFilters.push('invoice_numbers','sender_name','recipient_name','service_customer');
  for(const field of textFilters){
    const value=String(filters[field]??'').trim().slice(0,160);
    if(value)parts.push(Prisma.sql`position(lower(${value}) in lower(payload->>${field}))>0`);
  }
  for(const field of ['issued_at','last_movement_at','expected_delivery_at','source_delay_days','volume_count']){
    for(const suffix of ['from','to']){
      const v=String(filters[field+'_'+suffix]??'');
      if(!v)continue;
      const op=suffix==='from'?Prisma.sql`>=`:Prisma.sql`<=`;
      if(field.endsWith('_at')){
        ensure(/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().startsWith(v),'Data de filtro inválida.');
        parts.push(Prisma.sql`left(payload->>${field},10) ${op} ${v}`);
      }else{
        ensure(/^-?\d{1,10}$/.test(v),'Faixa numérica inválida.');
        parts.push(Prisma.sql`(payload->>${field})::numeric ${op} ${v}::numeric`);
      }
    }
  }
  const where=Prisma.sql`WHERE ${Prisma.join(parts,' AND ')}`;
  const items=await db.$queryRaw<any[]>(Prisma.sql`SELECT document_key,line,payload-'sender_name'-'recipient_name'-'service_customer'-'invoice_numbers'-'freight_value'-'total_value' AS data,rules FROM ssa_unshipped_rows ${where} ORDER BY line LIMIT 30 OFFSET ${(page-1)*30}`);
  const [counts]=await db.$queryRaw<any[]>(Prisma.sql`SELECT count(*)::int AS total,sum((payload->>'volume_count')::numeric)::text AS volumes FROM ssa_unshipped_rows ${where}`);
  const groups=await db.$queryRaw<any[]>(Prisma.sql`WITH selected AS (SELECT payload FROM ssa_unshipped_rows ${where})
    SELECT dimension,coalesce(nullif(payload->>dimension,''),'Não informado') AS label,count(*)::int AS documents,
      sum((payload->>'volume_count')::numeric)::text AS volumes
    FROM selected CROSS JOIN unnest(ARRAY['document_status','latest_occurrence','origin_branch','destination_branch','destination_state','destination_city','operational_route','document_type']) AS dimension
    GROUP BY 1,2 ORDER BY 1,documents DESC,label`);
  const auditSummary=await db.$queryRaw<any[]>(Prisma.sql`WITH selected AS (SELECT document_key,rules FROM ssa_unshipped_rows ${where}),
    latest AS (SELECT DISTINCT ON (a.document_key,a.rule) a.document_key,a.rule,a.state
       FROM ssa_unshipped_actions a JOIN ssa_unshipped_runs b ON b.id=a.run_id WHERE b.branch_id=${actor.branchId}::uuid
       ORDER BY a.document_key,a.rule,a.recorded_at DESC,a.id DESC)
    SELECT coalesce(latest.state,'Novo') AS state,count(*)::int AS findings,count(DISTINCT s.document_key)::int AS documents
    FROM selected s CROSS JOIN LATERAL unnest(s.rules) rule_code LEFT JOIN latest ON latest.document_key=s.document_key AND latest.rule=rule_code
    WHERE rule_code<>'AUD009' GROUP BY 1 ORDER BY 1`);
  return {id:run.id,groups,auditSummary,publishedAt:run.published_at,comparison:run.comparison,coverage:run.coverage,audits:run.report.audits,items,...counts};
}

export async function unshippedDetail(actor:Actor,id:string,line:number){
  const [row]=await db.$queryRaw<any[]>`SELECT r.document_key,r.payload,r.rules,b.report,b.published_at FROM ssa_unshipped_rows r JOIN ssa_unshipped_runs b ON b.id=r.run_id WHERE b.branch_id=${actor.branchId}::uuid AND b.published_at IS NOT NULL AND b.id=${id}::uuid AND r.line=${line}`;
  ensure(row,'Documento não localizado nesta consulta.');
  if(!['ADMIN','SUPERADMIN','SUPERVISOR'].includes(actor.role))for(const k of ['sender_name','recipient_name','service_customer','invoice_numbers','freight_value','total_value'])delete row.payload[k];
  const versions=await db.$queryRaw<{kind:string;published_at:Date;before:Record<string,string|null>|null;after:Record<string,string|null>|null}[]>`SELECT c.kind,b.published_at,p.payload AS before,n.payload AS after
    FROM ssa_unshipped_changes c JOIN ssa_unshipped_runs b ON b.id=c.run_id
    LEFT JOIN ssa_unshipped_rows p ON p.run_id=c.previous_run AND p.document_key=c.document_key
    LEFT JOIN ssa_unshipped_rows n ON n.run_id=c.run_id AND n.document_key=c.document_key
    WHERE b.branch_id=${actor.branchId}::uuid AND c.document_key=${row.document_key} ORDER BY b.published_at DESC`;
  const observations=versions.map(version=>({
    kind:version.kind,published_at:version.published_at,
    changes:version.kind==='changed'?row.report.schema.filter((s:any)=>Object.hasOwn(row.payload,s.field)&&version.before?.[s.field]!==version.after?.[s.field])
      .map((s:any)=>({field:s.original,before:version.before?.[s.field]??null,after:version.after?.[s.field]??null})):[],
  }));
  const actions=await db.$queryRaw<any[]>`SELECT a.rule,a.state,a.note,u.name,a.recorded_at FROM ssa_unshipped_actions a JOIN ssa_unshipped_runs b ON b.id=a.run_id LEFT JOIN users u ON u.id=a.actor_id WHERE b.branch_id=${actor.branchId}::uuid AND a.document_key=${row.document_key} ORDER BY a.recorded_at DESC`;
  const fields=Object.fromEntries(row.report.schema.filter((s:any)=>Object.hasOwn(row.payload,s.field)).map((s:any)=>[s.original,row.payload[s.field]]));
  const parts=[row.payload.origin_branch,row.payload.document_number,row.payload.document_series,row.payload.document_type].map(v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toUpperCase());
  parts[3]=parts[3].replace(/[- ]/g,'');
  const related=await db.$queryRaw<any[]>`SELECT id,reference_at,data->>'BB' AS trip,data->>'BG' AS trailer,data->>'BH' AS second_trailer
    FROM logistics_documents WHERE branch_id=${actor.branchId}::uuid AND composite_key=${JSON.stringify(parts)} AND NOT missing AND NOT historical_only LIMIT 2`;
  const now=Date.now();
  const localDate=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bahia',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  const hoursAgo=(v:string|null)=>v==null?null:(now-Date.parse(v+'-03:00'))/3600000;
  const movement=hoursAgo(row.payload.last_movement_at),transfer=hoursAgo(row.payload.last_transfer_at),due=hoursAgo(row.payload.expected_delivery_at);
  const emit=row.payload.issued_at?.slice(0,10);
  const until=due==null?null:-due;
  const deadlines=until==null?'Prazo desconhecido':until<0?'Previsão ultrapassada':row.payload.expected_delivery_at.startsWith(localDate)?'Vence hoje':until<=24?'Próximas 24 horas':until<=48?'Próximas 48 horas':'Dentro do prazo';
  const indicators={emission_age_days:emit?(Date.parse(localDate)-Date.parse(emit))/86400000:null,hours_since_last_movement:movement,hours_since_last_transfer:transfer,hours_until_expected_delivery:until,
    source_delay_days:row.payload.source_delay_days??null,delay_calculated_by_portal:due==null?null:Math.max(0,Math.floor(due/24)),deadline_classification:deadlines,
    data_freshness:movement==null?'Desconhecida':movement<0?'Movimentação futura':movement>72?'Acima de 72 horas':movement>48?'Acima de 48 horas':movement>24?'Acima de 24 horas':'Até 24 horas'};
  return {fields,indicators,rules:row.rules,observations,actions,related:related.length===1?related[0]:null};
}
export async function recordUnshippedAction(actor:Actor,id:string,line:number,rule:string,state:string,note:string){
  const count=await db.$executeRaw`INSERT INTO ssa_unshipped_actions(run_id,document_key,rule,state,actor_id,note)
    SELECT r.run_id,r.document_key,${rule},${state},${actor.id}::uuid,${note} FROM ssa_unshipped_rows r
    WHERE r.run_id=(SELECT id FROM ssa_unshipped_runs WHERE branch_id=${actor.branchId}::uuid AND published_at IS NOT NULL ORDER BY published_at DESC LIMIT 1)
    AND r.run_id=${id}::uuid AND r.line=${line} AND ${rule}=ANY(r.rules) AND ${rule}<>'AUD009'`;
  ensure(count===1,'Critério ou documento fora da consulta vigente.');
  return {saved:true};
}
