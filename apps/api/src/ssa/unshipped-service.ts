import {headers as operationalHeaders,columns as operationalColumns} from './import-reader';
import { Prisma } from '@prisma/client';
import { audit } from '../ledger';
import { unshippedHeaders,normalizeUnshippedHeader } from './unshipped';
import {db,transaction,type Tx} from '../db';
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

export async function publishUnshipped(actor:Actor,id:string){
  return db.$transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${actor.branchId+'unshipped'}))`;
    const [run]=await tx.$queryRaw<any[]>`SELECT * FROM ssa_unshipped_runs WHERE id=${id}::uuid AND branch_id=${actor.branchId}::uuid FOR UPDATE`;
    ensure(run&&!run.report.errors.length,'Prévia inválida.');
    const [active]=await tx.$queryRaw<any[]>`SELECT id FROM ssa_unshipped_runs WHERE branch_id=${actor.branchId}::uuid AND published_at IS NOT NULL ORDER BY published_at DESC LIMIT 1`;
    if(active?.id===id)return {id};
    const [previous]=await tx.$queryRaw<any[]>`SELECT id,coverage FROM ssa_unshipped_runs WHERE branch_id=${actor.branchId}::uuid AND published_at IS NOT NULL AND id<>${id}::uuid ORDER BY published_at DESC LIMIT 1`;
    const prior=previous?.id??null;
    const coverage=previous?.coverage||'Consulta atual';
    await tx.$executeRaw`DELETE FROM ssa_unshipped_changes WHERE run_id=${id}::uuid`;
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
  const queueScope=Prisma.sql`upper(trim(payload->>'current_branch')) IN ('SSA','SALVADOR','SALVADOR - SSA')
    AND lower(trim(payload->>'document_status')) IN ('aguardando transferência','aguardando transferencia','aguardando viagem')`;
  const localCase=Prisma.sql`(${queueScope} AND upper(trim(payload->>'destination_branch')) IN ('SSA','SALVADOR','SALVADOR - SSA'))`;
  if(filters.scope==='queue')parts.push(queueScope);
  if(filters.scope==='local')parts.push(localCase);
  if(filters.scope==='outbound')parts.push(Prisma.sql`
    upper(trim(payload->>'current_branch')) IN ('SSA','SALVADOR','SALVADOR - SSA')
    AND (lower(trim(payload->>'document_status'))='aguardando viagem' OR (lower(trim(payload->>'document_status')) IN ('aguardando transferência','aguardando transferencia')
    AND nullif(trim(payload->>'destination_branch'),'') IS NOT NULL
    AND upper(trim(payload->>'destination_branch')) NOT IN ('SSA','SALVADOR','SALVADOR - SSA')))`);
  if(search)parts.push(Prisma.sql`position(lower(${search}) in lower(concat_ws(' ',payload->>'document_number',payload->>'document_series',payload->>'current_branch',payload->>'operational_route',payload->>'document_status'
    ${financial?Prisma.sql`,payload->>'invoice_numbers'`:Prisma.empty})))>0`);
  const textFilters=['document_number','document_series','document_type','document_status','latest_occurrence','origin_branch','current_branch','destination_branch','destination_city','destination_state','operational_route','label_route'];
  if(financial)textFilters.push('invoice_numbers','sender_name','recipient_name','service_customer');
  if(filters.clientDimension!==undefined){
    const dimension=String(filters.clientDimension);
    ensure(['destination_branch','operational_route','document_type','document_status',...(financial?['sender_name','recipient_name','service_customer']:[])].includes(dimension),'Consulta por cliente indisponível.');
    ensure(typeof filters.clientLabel==='string','Cliente inválido.');
    parts.push(Prisma.sql`coalesce(nullif(payload->>${dimension},''),'Não informado')=${filters.clientLabel}`);
  }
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
  const baseWhere=Prisma.sql`WHERE ${Prisma.join(parts,' AND ')}`;
  const [priorities]=await db.$queryRaw<any[]>(Prisma.sql`SELECT count(*)::int AS documents,
    sum((payload->>'volume_count')::numeric)::text AS volumes,
    count(*) FILTER(WHERE 'AUD008'=ANY(rules))::int AS no_destination,
    count(*) FILTER(WHERE 'AUD004'=ANY(rules))::int AS no_deadline,
    count(*) FILTER(WHERE 'AUD005'=ANY(rules))::int AS delayed,
    count(*) FILTER(WHERE 'AUD012'=ANY(rules))::int AS stale
    FROM ssa_unshipped_rows ${baseWhere}`);
  if(rule)parts.push(Prisma.sql`${rule}=ANY(rules)`);
  const where=Prisma.sql`WHERE ${Prisma.join(parts,' AND ')}`;
  const items=await db.$queryRaw<any[]>(Prisma.sql`SELECT document_key,line,run_id,${localCase} AS local_case,${financial?Prisma.sql`payload-'freight_value'`:Prisma.sql`payload-'sender_name'-'recipient_name'-'service_customer'-'invoice_numbers'-'freight_value'-'total_value'`} AS data,rules,
    (SELECT jsonb_build_object('state',a.state,'assignee',a.assignee,'note',a.note,'context',a.context)
     FROM ssa_unshipped_actions a JOIN ssa_unshipped_runs b ON b.id=a.run_id
     WHERE b.branch_id=${actor.branchId}::uuid AND a.document_key=ssa_unshipped_rows.document_key
       AND a.rule='DOCUMENT' ORDER BY a.recorded_at DESC,a.id DESC LIMIT 1) AS treatment,
    (now() AT TIME ZONE 'America/Bahia')::date - (payload->>'issued_at')::timestamp::date AS emission_days,
    (now() AT TIME ZONE 'America/Bahia')::date - (payload->>'last_movement_at')::timestamp::date AS movement_days
    FROM ssa_unshipped_rows ${where} ORDER BY (payload->>'issued_at')::timestamp ASC NULLS LAST,line LIMIT 30 OFFSET ${(page-1)*30}`);
  if(items.length){
    const extras=await db.$queryRaw<any[]>(Prisma.sql`SELECT line,operational->>'BB' AS trip,physical_state,physical->>'location' AS location FROM ssa_unshipped_cases WHERE branch_id=${actor.branchId}::uuid AND run_id=${run.id}::uuid AND line IN (${Prisma.join(items.map(r=>r.line))})`);
    const byLine=new Map(extras.map(r=>[r.line,r]));for(const item of items)Object.assign(item,byLine.get(item.line));
  }
  const [counts]=await db.$queryRaw<any[]>(Prisma.sql`SELECT count(*)::int AS total,count(*) FILTER(WHERE ${localCase})::int AS local_count,sum((payload->>'volume_count')::numeric)::text AS volumes
    ${financial?Prisma.sql`,sum((payload->>'total_value')::numeric)::text AS cargo_value`:Prisma.empty}
    FROM ssa_unshipped_rows ${where}`);
  const dimensions=['document_status','latest_occurrence','origin_branch','destination_branch','destination_state','destination_city','operational_route','document_type'];
  if(financial)dimensions.push('service_customer','sender_name','recipient_name');
  const groups=await db.$queryRaw<any[]>(Prisma.sql`WITH selected AS (SELECT payload FROM ssa_unshipped_rows ${where})
    SELECT dimension,coalesce(nullif(payload->>dimension,''),'Não informado') AS label,count(*)::int AS documents,
      sum((payload->>'volume_count')::numeric)::text AS volumes
    FROM selected CROSS JOIN unnest(ARRAY[${Prisma.join(dimensions)}]::text[]) AS dimension
    GROUP BY 1,2 ORDER BY 1,documents DESC,label`);
  const auditSummary=await db.$queryRaw<any[]>(Prisma.sql`WITH selected AS (SELECT document_key,rules FROM ssa_unshipped_rows ${where}),
    latest AS (SELECT DISTINCT ON (a.document_key,a.rule) a.document_key,a.rule,a.state
       FROM ssa_unshipped_actions a JOIN ssa_unshipped_runs b ON b.id=a.run_id WHERE b.branch_id=${actor.branchId}::uuid
       ORDER BY a.document_key,a.rule,a.recorded_at DESC,a.id DESC)
    SELECT coalesce(latest.state,'Novo') AS state,count(*)::int AS findings,count(DISTINCT s.document_key)::int AS documents
    FROM selected s CROSS JOIN LATERAL unnest(s.rules) rule_code LEFT JOIN latest ON latest.document_key=s.document_key AND latest.rule=rule_code
    WHERE rule_code<>'AUD009' GROUP BY 1 ORDER BY 1`);
  return {id:run.id,groups,auditSummary,priorities,staleHours:run.report.staleHours??48,publishedAt:run.published_at,comparison:run.comparison,coverage:run.coverage,audits:Object.fromEntries(Object.entries(run.report.audits||{}).filter(([k])=>k!=='AUD001')),items,...counts};
}

export async function unshippedDetail(actor:Actor,id:string,line:number){
  const [row]=await db.$queryRaw<any[]>`SELECT r.document_key,encode(sha256(convert_to(r.document_key,'UTF8')),'hex') AS evidence_key,r.payload,r.rules,b.report,b.published_at FROM ssa_unshipped_rows r JOIN ssa_unshipped_runs b ON b.id=r.run_id WHERE b.branch_id=${actor.branchId}::uuid AND b.published_at IS NOT NULL AND b.id=${id}::uuid AND r.line=${line}`;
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
  const actions=await db.$queryRaw<any[]>`SELECT a.context,a.rule,a.state,a.note,a.assignee,u.name,a.recorded_at FROM ssa_unshipped_actions a JOIN ssa_unshipped_runs b ON b.id=a.run_id LEFT JOIN users u ON u.id=a.actor_id WHERE b.branch_id=${actor.branchId}::uuid AND a.document_key=${row.document_key} ORDER BY a.recorded_at DESC`;
  const fields=Object.fromEntries(row.report.schema.filter((s:any)=>Object.hasOwn(row.payload,s.field)).map((s:any)=>[s.original,row.payload[s.field]]));
  const [match]=await db.$queryRaw<any[]>`SELECT m.matches,m.historical,m.operational_id AS id,m.reference_at,m.data AS source,
    m.data->>'BB' AS trip,m.data->>'AW' AS trip_number,m.data->>'BG' AS trailer,m.data->>'BH' AS second_trailer,
    m.data->>'AE' AS current_branch,m.data->>'U' AS delivery_branch,m.data->>'AD' AS status,m.data->>'AI' AS volumes,
    m.data->>'AL' AS occurrence,m.data->>'AM' AS occurrence_at,m.data->>'AN' AS occurrence_owner,
    m.data->>'AO' AS responsibility,m.data->>'BL' AS modified_by,m.data->>'BM' AS created_by,
    m.data->>'W' AS original_deadline,m.data->>'X' AS updated_deadline,m.data->>'AX' AS plate,
    m.data->>'AY' AS driver,m.data->>'AZ' AS started_at,m.data->>'BE' AS arrived_at,m.data->>'BF' AS route
    FROM ssa_unshipped_matches m
    WHERE m.run_id=${id}::uuid AND m.line=${line}`;
  const [availability]=match.matches===0?await db.$queryRaw<{ready:boolean}[]>`SELECT EXISTS(SELECT FROM data_import_batches WHERE branch_id=${actor.branchId}::uuid AND status='PUBLISHED') OR EXISTS(SELECT FROM logistics_documents WHERE branch_id=${actor.branchId}::uuid) AS ready`:[{ready:true}];
  const reconciliation=!availability.ready?'Aguardando atualização da base operacional':match.matches>1?'Correspondência ambígua':match.matches===0?'Documento não encontrado':match.historical?'Correspondência histórica':'Correspondência encontrada';
  if(!['ADMIN','SUPERADMIN','SUPERVISOR'].includes(actor.role)){
    for(const field of ['driver','occurrence_owner','created_by','modified_by'])delete match[field];
  }
  const permitted=['ADMIN','SUPERADMIN','SUPERVISOR'].includes(actor.role);
  const publicColumns='A B C D E F G H S T U V W X Y AD AE AG AH AI AK AL AM AO AR AS AT AU AV AW AX AZ BA BB BC BE BF BG BH'.split(' ');
  const sourceFields=match.source?operationalColumns.flatMap((col,i)=>permitted||publicColumns.includes(col)?[{column:col,label:operationalHeaders[i]+(col==='AY'?' (AY)':col==='BD'?' (BD)':''),value:match.source[col]??null}]:[]):[];
  const differences=match.id?[['Filial atual','current_branch','AE'],['Status','document_status','AD'],['Volumes','volume_count','AI'],['Previsão de entrega','expected_delivery_at','X']].flatMap(([label,field,col])=>{
    const left=row.payload[field],right=match.source[col];
    if(left==null||right==null||normalizeUnshippedHeader(left)===normalizeUnshippedHeader(right))return [];
    if(field==='expected_delivery_at'&&Date.parse(left+'-03:00')===Date.parse(String(right)+'-03:00'))return [];
    return [{label,left,right}];
  }):[];
  const older=!!(match.reference_at&&row.payload.last_movement_at&&new Date(match.reference_at).getTime()<Date.parse(row.payload.last_movement_at+'-03:00'));
  const signals:string[]=[];
  if(match.trip||match.trip_number)signals.push('Viagem vinculada');
  if(match.started_at)signals.push('Início da viagem registrado');
  if(match.arrived_at)signals.push('Chegada do veículo registrada');
  if(/falta|reconferência/i.test(match.occurrence||''))signals.push('Ocorrência de falta ou reconferência');
  if(older)signals.push('Resumo anterior à última movimentação');
  if(match.matches===0)signals.push('Sem correspondência disponível');
  if(match.matches>1)signals.push('Identidade requer validação');
  delete match.source;
  if(permitted&&match.id)await db.$transaction(tx=>audit(tx,actor,'VIEW','unshipped-operational-detail',match.id,{run:id,line}));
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
  const auditMatches = row.payload.document_number ? await db.$queryRaw<any[]>`
    SELECT r.process_number AS "processNumber",r.document_number AS "documentNumber",
      r.process_status AS "processStatus",r.document_status AS "documentStatus",
      r.last_scan_at AS "lastScanAt",r.city,r.route,r.volumes,
      r.fields->>'Filial de Entrega' AS "deliveryBranch",p.reference_at AS "referenceAt"
    FROM ssa_audit_processes p JOIN ssa_audit_rows r
      ON r.branch_id=p.branch_id AND r.import_id=p.import_id AND r.process_key=p.process_key
    WHERE p.branch_id=${actor.branchId}::uuid
      AND upper(regexp_replace(coalesce(r.document_number,''),'[^a-zA-Z0-9]','','g'))=
        upper(regexp_replace(${String(row.payload.document_number)},'[^a-zA-Z0-9]','','g'))
      AND regexp_replace(${String(row.payload.document_number)},'[^a-zA-Z0-9]','','g')<>''
    ORDER BY p.reference_at DESC,r.opened_at DESC LIMIT 20
  ` : [];
  return {fields,documentNumber:row.payload.document_number,evidenceKey:row.evidence_key,signals,sourceFields,differences,complementStatus:older?'Dados complementares desatualizados':null,indicators,rules:row.rules,observations,actions,auditMatches,reconciliation,publication:row.published_at,related:match.id?match:null};
}
export async function recordUnshippedAction(actor:Actor,id:string,line:number,rule:string,state:string,note:string,context:Record<string,unknown>={}){
  return transaction(tx=>appendAction(tx,actor,id,line,rule,state,note,context));
}
export async function bulkUnshippedActions(actor:Actor,id:string,lines:number[],state:string,note:string,delegateId=''){
  ensure(new Set(lines).size===lines.length,'Documento repetido na seleção.');
  return transaction(async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${actor.branchId+'unshipped'}))`;
    const [latest]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM ssa_unshipped_runs WHERE branch_id=${actor.branchId}::uuid AND published_at IS NOT NULL ORDER BY published_at DESC LIMIT 1`;
    ensure(latest?.id===id,'A consulta foi atualizada. Confira a seleção antes de registrar o lote.');
    const context=delegateId?{delegateId}:{};
    for(const line of [...lines].sort((a,b)=>a-b))await appendAction(tx,actor,id,line,'DOCUMENT',state,note,{...context});
    return {saved:lines.length};
  });
}
async function appendAction(tx:Tx,actor:Actor,id:string,line:number,rule:string,state:string,note:string,context:Record<string,unknown>){
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${actor.branchId+'unshipped'}))`;
  const [previous]=await tx.$queryRaw<any[]>`SELECT a.context,a.state,a.note,a.assignee FROM ssa_unshipped_rows r JOIN ssa_unshipped_runs b ON b.id=r.run_id JOIN ssa_unshipped_actions a ON a.document_key=r.document_key JOIN ssa_unshipped_runs ab ON ab.id=a.run_id AND ab.branch_id=b.branch_id WHERE r.run_id=${id}::uuid AND b.branch_id=${actor.branchId}::uuid AND r.line=${line} AND a.rule=${rule} ORDER BY a.recorded_at DESC,a.id DESC LIMIT 1`;
  if(['Resolvida','Resolvido','Justificado'].includes(previous?.state))ensure(['Reaberta','Reaberto'].includes(state),'Reabra a tratativa antes de registrar outra providência.');
  const preserved=['sector','priority','reason','next','due','delegateId','delegateName'];
  for(const key of preserved)if(!Object.hasOwn(context,key)&&previous?.context?.[key]!=null)context[key]=previous.context[key];
  if(context.delegateId===''){delete context.delegateId;context.delegateName='';}
  if(context.delegateId){
    const person=await tx.user.findFirst({where:{id:String(context.delegateId),branchId:actor.branchId,active:true},select:{name:true}});
    ensure(person,'Encaminhamento exige um usuário ativo da filial.');
    context.delegateName=person.name;
  }
  if(context.assessment==='Divergência confirmada'||context.confirmedResponsibility){
    ensure(['ADMIN','SUPERADMIN','SUPERVISOR'].includes(actor.role)&&String(context.reason||'').trim()&&String(context.evidence||'').trim(),'A confirmação exige validação da supervisão, motivo e evidência.');
  }
  if(['Resolvida','Resolvido','Justificado'].includes(state)){
    ensure(!['MERCADORIA EMBARCADA','VIAGEM VINCULADA'].includes(normalizeUnshippedHeader(context.evidence)),'Informe evidência operacional da resolução.');
  }
  if(['Resolvida','Resolvido','Justificado'].includes(state))ensure(String(context.reason??'').trim()&&String(context.evidence??'').trim(),'Informe o motivo e a referência da evidência para encerrar.');
  if(['Localizada','Localizada parcialmente','Não localizada'].includes(state)){
    ensure(rule==='DOCUMENT'&&String(context.location??'').trim()&&String(context.evidence??'').trim(),'Informe o local da busca e a evidência da conferência.');
    const [source]=await tx.$queryRaw<{expected:number|null}[]>`SELECT (payload->>'volume_count')::int AS expected FROM ssa_unshipped_rows r JOIN ssa_unshipped_runs b ON r.run_id=b.id WHERE b.branch_id=${actor.branchId}::uuid AND b.id=${id}::uuid AND r.line=${line}`;
    const found=context.located;
    const scans=String(context.scans||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    if(scans.length)ensure(new Set(scans).size===scans.length&&scans.length===found,'Confira os códigos distintos e a quantidade localizada.');
    context={...context,expected:source?.expected,missing:source?.expected==null||typeof found!=='number'?null:source.expected-found};
    ensure(typeof found==='number'&&source?.expected!=null&&(state==='Não localizada'?found===0:state==='Localizada'?found>0&&found===source.expected:found>0&&found<source.expected),'A quantidade localizada deve corresponder ao resultado da busca física.');
  }
  const count=await tx.$executeRaw`INSERT INTO ssa_unshipped_actions(run_id,document_key,rule,state,actor_id,note,assignee,context)
    SELECT r.run_id,r.document_key,${rule},${state},${actor.id}::uuid,${note},${actor.name},${JSON.stringify(context)}::jsonb FROM ssa_unshipped_rows r
    WHERE r.run_id=(SELECT b.id FROM ssa_unshipped_runs b JOIN ssa_unshipped_rows latest ON latest.run_id=b.id WHERE b.branch_id=${actor.branchId}::uuid AND b.published_at IS NOT NULL AND latest.document_key=r.document_key ORDER BY b.published_at DESC LIMIT 1)
    AND r.run_id=${id}::uuid AND r.line=${line} AND (${rule}='DOCUMENT' OR ${rule}=ANY(r.rules)) AND ${rule} NOT IN ('AUD009','AUD001')`;
  ensure(count===1,'Critério ou documento fora da consulta vigente.');
  await audit(tx,actor,'UPDATE','unshipped-treatment',id+'/'+line,{rule,state,note,context,author:actor.name},previous);
  return {saved:true};
}
