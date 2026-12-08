import { Prisma } from '@prisma/client';
import { db, transaction } from '../db';
import { Actor, authorize } from '../access';
import { audit } from '../ledger';
import { ensure, parse, uuid } from '../validation';
import { bahiaDay, checkedDay, conditions, facts, paging } from './deadlines';
import { readOccurrenceSource } from './occurrence-source';
import { readXlsx } from './import-xlsx';
import path from 'node:path';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { z } from 'zod';
import { config } from '../config';
const sql=Prisma.sql;

export async function distribution(branch:string,q:any,includeFinancial=false):Promise<{items:any[];total:number;page:number;pageSize:number;day:string;summary:Record<string,number>}> {
  const {page,pageSize}=paging(q),needle=String(q.q||'').trim().slice(0,150);
  const prefix=facts(branch,bahiaDay(),7);
  const financial=includeFinancial?sql`, CASE WHEN count(data->>'AF')=count(*) THEN sum((data->>'AF')::numeric)::text END AS "goodsValue",
    CASE WHEN count(data->>'AA')=count(*) THEN sum((data->>'AA')::numeric)::text END AS freight,
    CASE WHEN count(data->>'AB')=count(*) THEN sum((data->>'AB')::numeric)::text END AS taxes`:Prisma.empty;
  const where=sql`WHERE NOT missing AND NOT historical_only AND status IN ('Distribuído','Em Trânsito','Aguardando Distribuição','Aguardando Redistribuição','Aguardando Distribuição Agendada','Aguardando Redistribuição Agendada')
    AND position(lower(${needle}) IN lower(concat_ws(' ',data->>'AY',data->>'BD',data->>'AX',data->>'BA',trip)))>0`;
  const queueCounts=sql`count(*) FILTER (WHERE NOT delivered AND status IN ('Distribuído','Em Trânsito'))::int AS "inTransit",
    count(*) FILTER (WHERE NOT delivered AND status IN ('Aguardando Distribuição','Aguardando Distribuição Agendada'))::int AS waiting,
    count(*) FILTER (WHERE NOT delivered AND status='Aguardando Redistribuição')::int AS returned,
    count(*) FILTER (WHERE NOT delivered AND status='Aguardando Redistribuição Agendada')::int AS "scheduledRedistribution"`;
  const [rows,[total],[summary]]=await Promise.all([
    db.$queryRaw<any[]>(sql`${prefix} SELECT coalesce(nullif(data->>'AY',''),nullif(data->>'BD',''),'Não informado') AS driver,
      data->>'AX' AS vehicle,data->>'BA' AS region,trip,status ${financial},sum((data->>'AG')::numeric)::float8 AS weight,count(*)::int AS documents,sum(volumes)::int AS volumes,
      ${queueCounts},count(*) FILTER(WHERE delivered)::int delivered,count(*) FILTER(WHERE NOT delivered)::int pending,
      count(*) FILTER(WHERE NOT delivered AND days<0)::int overdue,count(*) FILTER(WHERE NOT delivered AND days=0)::int today,
      count(*) FILTER(WHERE NOT delivered AND days=1)::int tomorrow,count(*) FILTER(WHERE scheduled IS NOT NULL)::int appointments,
      count(*) FILTER(WHERE occurrence IS NOT NULL)::int occurrences
      FROM facts ${where} GROUP BY 1,2,3,4,5 ORDER BY overdue DESC,tomorrow DESC,driver LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}`),
    db.$queryRaw<any[]>(sql`${prefix} SELECT count(*)::int total FROM (SELECT 1 FROM facts ${where} GROUP BY coalesce(nullif(data->>'AY',''),nullif(data->>'BD',''),'Não informado'),data->>'AX',data->>'BA',trip,status) groups`),
    db.$queryRaw<any[]>(sql`${prefix} SELECT count(*)::int documents,coalesce(sum(volumes),0)::int volumes,
      count(DISTINCT coalesce(nullif(data->>'AY',''),nullif(data->>'BD',''))) FILTER(WHERE NOT delivered)::int drivers,
      count(DISTINCT nullif(data->>'AX','')) FILTER(WHERE NOT delivered)::int vehicles,
      ${queueCounts},count(*) FILTER(WHERE delivered)::int delivered,count(*) FILTER(WHERE NOT delivered)::int pending,
      count(*) FILTER(WHERE NOT delivered AND days<0)::int overdue,count(*) FILTER(WHERE occurrence IS NOT NULL)::int occurrences
      FROM facts ${where}`)
  ]);
  return {items:rows,total:total.total,page,pageSize,day:bahiaDay(),summary};
}
export async function warehouse(branch:string,q:any={}) {
  if(q.regional==='1'){
    const day=bahiaDay(),scope={...q,filter:q.filter||'open',warehouseDeadline:undefined};
    const [rows,[options]]=await Promise.all([
      db.$queryRaw<any[]>(sql`${facts(branch,day,7,q.deadlineMode)} SELECT coalesce(branch,'') branch,count(*)::int documents,
        count(*) FILTER(WHERE days<0)::int overdue,count(*) FILTER(WHERE days=0)::int d0,
        count(*) FILTER(WHERE days=1)::int d1,count(*) FILTER(WHERE days=2)::int d2,count(*) FILTER(WHERE days=3)::int d3,
        count(*) FILTER(WHERE days IS NULL)::int none, sum(volumes)::float8 volumes
        FROM facts ${conditions(scope)} GROUP BY 1 ORDER BY overdue DESC,d0 DESC,documents DESC,branch`),
      db.$queryRaw<any[]>`SELECT array_remove(array_agg(DISTINCT data->>'BA' ORDER BY data->>'BA'),NULL) regions,
        array_remove(array_agg(DISTINCT data->>'S' ORDER BY data->>'S'),NULL) cities,
        array_agg(DISTINCT coalesce(branch,'') ORDER BY coalesce(branch,'')) branches,count(*)::int general,
        max(reference_at) AS "referenceAt" FROM ssa_document_facts
        WHERE branch_id=${branch}::uuid AND NOT delivered AND NOT historical_only AND NOT missing`
    ]);
    return {day,rows,...options};
  }
  const [summary]=await db.$queryRaw<any[]>(sql`${facts(branch,bahiaDay(),7)} SELECT count(*)::int documents,coalesce(sum(volumes),0)::int volumes,
    count(*) FILTER(WHERE physical='Conferida na liberação')::int checked,
    count(*) FILTER(WHERE stage IN ('unloading','paused'))::int unloading,
    count(*) FILTER(WHERE stage IN ('finished','checking'))::int checking,
    count(*) FILTER(WHERE arrived_at IS NULL)::int unknown,
    count(*) FILTER(WHERE physical='Conferida na liberação' AND EXISTS(SELECT 1 FROM ssa_unloading u WHERE u.branch_id=facts.branch_id AND u.trip=facts.trip AND u.released_at<now()-interval '24 hours'))::int over24,
    count(*) FILTER(WHERE physical='Conferida na liberação' AND EXISTS(SELECT 1 FROM ssa_unloading u WHERE u.branch_id=facts.branch_id AND u.trip=facts.trip AND u.released_at<now()-interval '48 hours'))::int over48,
    count(*) FILTER(WHERE physical='Conferida na liberação' AND EXISTS(SELECT 1 FROM ssa_unloading u WHERE u.branch_id=facts.branch_id AND u.trip=facts.trip AND u.released_at<now()-interval '72 hours'))::int over72
    FROM facts WHERE NOT delivered AND ((NOT missing AND NOT historical_only AND branch ~* '(^SSA$|[-–—] *SSA$)') OR stage IS NOT NULL)`);
  return {summary,day:bahiaDay()};
}
export async function customers(branch:string,q:any={}) {
  const {page,pageSize}=paging(q),needle=String(q.q||'').trim().slice(0,150);
  const [stores,documents,[total]]=await Promise.all([
    db.$queryRaw<any[]>`SELECT id,cnpj,sap_code AS "sapCode",store_code AS "storeCode",name,original_classification AS classification,
      procedure,agenda_source AS "agendaSource",scheduling_required AS "schedulingRequired",source_file AS "sourceFile",updated_at AS "updatedAt",updated_at::text AS revision
      FROM ssa_customer_procedures WHERE branch_id=${branch}::uuid AND position(lower(${needle}) IN lower(concat_ws(' ',cnpj,name,sap_code,store_code)))>0 ORDER BY name LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}`,
    db.$queryRaw<any[]>(sql`${facts(branch,bahiaDay(),7)} SELECT c.id,c.cnpj,c.name,c.original_classification AS classification,count(*)::int documents,coalesce(sum(f.volumes),0)::int volumes,
      count(*) FILTER(WHERE f.days<0)::int overdue,count(*) FILTER(WHERE (f.scheduling OR f."requiresAppointment" IS TRUE) AND f.scheduled IS NULL)::int scheduling,
      count(*) FILTER(WHERE f.occurrence IS NOT NULL)::int occurrences,count(*) FILTER(WHERE f.occurrence IS NULL)::int awaitingOccurrence,
      count(*) FILTER(WHERE f.status='Em Transferência')::int transfer,
      count(*) FILTER(WHERE f.stage IS NOT NULL)::int physicalOperation
      FROM facts f JOIN ssa_customer_procedures c ON c.branch_id=f.branch_id AND c.cnpj=regexp_replace(f.data->>'O','[^0-9]','','g')
      WHERE NOT f.delivered AND ((NOT f.missing AND NOT f.historical_only) OR f.stage IS NOT NULL) GROUP BY c.id ORDER BY documents DESC`),
    db.$queryRaw<any[]>`SELECT count(*)::int total FROM ssa_customer_procedures WHERE branch_id=${branch}::uuid AND position(lower(${needle}) IN lower(concat_ws(' ',cnpj,name,sap_code,store_code)))>0`,
  ]);
  return {stores,documents,total:total.total,page,pageSize};
}
function administrator(actor:Actor,action='edit') {
  authorize(actor,'operational',action);
  if(!['ADMIN','SUPERADMIN'].includes(actor.role))throw new ForbiddenException('Operação restrita à administração da filial.');
}

async function warehouseCatalog(filename:string) {
  const vehicles:Record<string,string>={}, cargo:Record<string,string>={},warnings:string[]=[];
  let header=false,offset=0;
  try{
    for await(const {row,cells} of readXlsx(filename,'Base-Veic x Cnpj Priori')){
      if(!cells.some(v=>v!=null&&v!==''))continue;
      if(!header){
        offset=cells.findIndex(v=>String(v??'').trim().toLowerCase()==='placa');
        ensure(offset>=0 && [[1,'cidade'],[5,'cnpj'],[6,'canal']].every(([i,h])=>String(cells[offset+Number(i)]??'').trim().toLowerCase()===h),'Cabeçalho inválido na base de veículos e operações.');
        header=true;continue;
      }
      ensure(row<=20001,'Cadastro complementar excede o limite de 20 mil linhas.');
      const [plate,base,document,label]=[0,1,5,6].map(i=>String(cells[offset+i]??'').trim());
      if(plate){
        const key=plate.toUpperCase().replace(/[- ]/g,'');
        if(!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(key)) warnings.push('Linha '+row+' · placa fora do padrão, vínculo de veículo ignorado.');
        else {ensure(base && (!vehicles[key]||vehicles[key]===base),'Bases conflitantes ou ausentes na linha '+row);vehicles[key]=base;}
      }
      if(document||label){
        const key=document.replace(/[.\/\s-]/g,'');
        ensure(/^\d{14}$/.test(key)&&label&&(!cargo[key]||cargo[key]===label),'CNPJ ou classificação inconsistente na linha '+row);
        cargo[key]=label;
      }
    }
  }catch(error){if(error instanceof Error && error.message==='Aba selecionada não encontrada.')return null;throw error;}
  return {vehicles,cargo,warnings};
}
export async function importCustomers(actor:Actor,filename:string,originalName:string,confirm=false,previewHash?:string):Promise<{count:number;rows:{cnpj:string;classification:string;sap:string;store:string;name:string}[];previewHash:string;previewLimited:boolean;confirmed:boolean;occurrenceRows:number;catalog:{vehicles:number;cargo:number;warnings:string[]}|null}> {
  administrator(actor,'import');
  const sha256=createHash('sha256').update(await readFile(filename)).digest('hex');
  ensure(config.secret.length>=32,'Configure o segredo da sessão antes de conferir arquivos.');
  const signature=(expires:string)=>createHmac('sha256',config.secret).update(['customer-preview',actor.id,actor.branchId,sha256,expires].join(':')).digest('hex');
  if(confirm){
    const [hash,expires,signed,...extra]=(previewHash||'').split('.');
    const valid=hash===sha256&&/^\d{13}$/.test(expires||'')&&+expires>=Date.now()&&+expires<=Date.now()+31*60000&&/^[a-f0-9]{64}$/.test(signed||'')&&!extra.length;
    ensure(valid&&timingSafeEqual(Buffer.from(signed,'hex'),Buffer.from(signature(expires),'hex')),'O arquivo mudou, a prévia expirou ou não foi conferida. Gere uma nova prévia.');
  }
  const rows:{cnpj:string,classification:string,sap:string,store:string,name:string}[]=[];
  const agenda=/\.xlsm$/i.test(originalName);
  const agendaRows:{cnpj:string;name:string;address:string;contact:string;requirement:string;channel:string}[]=[];
  let header=false,agendaOffset=0;
  for await(const {cells} of readXlsx(filename,agenda?'Cli Agendados':'CNPJ BOTICA')){
    if(!cells.some(x=>x!=null&&x!==''))continue;
    if(agenda){
      const start=cells.findIndex(value=>value!=null&&value!=='');
      if(!header){
        ensure(['Destinatario','End','Tipo Agenda','Agendamento','cnpj','Canal'].every((h,i)=>String(cells[start+i]??'').trim().toLowerCase()===h.toLowerCase()),'Cabeçalho inválido em Cli Agendados.');
        agendaOffset=start;header=true;continue;
      }
      const [name,address,contact,requirement,tax,channel]=Array.from({length:6},(_,i)=>String(cells[agendaOffset+i]??'').trim());
      const cnpj=tax.replace(/[.\/\s-]/g,'');
      ensure(/^\d{14}$/.test(cnpj)&&!/^0+$/.test(cnpj)&&rows.length<20000,'Cliente com CNPJ inválido na linha de cadastro '+(rows.length+2)+'.');
      agendaRows.push({cnpj,name,address,contact,requirement,channel});
      rows.push({cnpj,name,sap:'',store:'',classification:channel});
      continue;
    }
    if(!header){
      const normalized=cells.slice(0,5).map(x=>String(x??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]/g,''));
      ensure(normalized[0]==='CNPJ'&&normalized[1]==='OCC'&&['CODSAP','CODIGOSAP','SAP'].includes(normalized[2])&&['CODIGODALOJA','CODDALOJA','CODLOJA'].includes(normalized[3])&&normalized[4]==='NOMEDALOJA','Confira as cinco colunas do cadastro CNPJ BOTICA.');
      header=true;continue;
    }
    const rawCnpj=String(cells[0]??'').trim().replace(/[.\-/\s]/g,'');
    ensure(/^\d{1,14}$/.test(rawCnpj),'CNPJ inválido na base de lojas.');
    const cnpj=rawCnpj.padStart(14,'0');
    ensure(cnpj!=='00000000000000','CNPJ inválido na base de lojas.');
    ensure(rows.length<20000,'Limite de lojas excedido.');
    const row={cnpj,classification:String(cells[1]??''),sap:String(cells[2]??''),store:String(cells[3]??''),name:String(cells[4]??'').trim()};
    ensure(row.name.length>0&&row.name.length<=250&&[row.classification,row.sap,row.store].every(x=>x.length<=200),'Conteúdo de loja inválido ou excessivo.');
    rows.push(row);
  }
  ensure(header&&rows.length&&new Set(rows.map(r=>r.cnpj)).size===rows.length,'Base de lojas vazia ou com CNPJ duplicado.');
  const occurrenceRows=agenda?await readOccurrenceSource(filename):[];
  const catalog=agenda?await warehouseCatalog(filename):null;
  if(confirm)await transaction(async tx=>{
    if(agenda){
      await tx.$executeRaw`INSERT INTO ssa_customer_procedures(branch_id,cnpj,name,agenda_source,source_file,user_id)
        SELECT ${actor.branchId}::uuid,r->>'cnpj',r->>'name',r,${path.basename(originalName)},${actor.id}::uuid
        FROM jsonb_array_elements(${JSON.stringify(agendaRows)}::jsonb) r
        ON CONFLICT(branch_id,cnpj) DO UPDATE SET agenda_source=excluded.agenda_source,updated_at=now(),user_id=excluded.user_id`;
    }else for(const r of rows)await tx.$executeRaw`INSERT INTO ssa_customer_procedures(branch_id,cnpj,sap_code,store_code,name,original_classification,source_file,user_id)
      VALUES(${actor.branchId}::uuid,${r.cnpj},${r.sap},${r.store},${r.name},${r.classification},${path.basename(originalName)},${actor.id}::uuid)
      ON CONFLICT(branch_id,cnpj) DO UPDATE SET sap_code=excluded.sap_code,store_code=excluded.store_code,name=excluded.name,
      original_classification=excluded.original_classification,source_file=excluded.source_file,updated_at=now(),user_id=excluded.user_id`;
    if(occurrenceRows.length){
      const [source]=await tx.$queryRaw<{id:string}[]>`INSERT INTO ssa_occurrence_sources(branch_id,file_hash,filename,user_id) VALUES(${actor.branchId}::uuid,${sha256},${path.basename(originalName)},${actor.id}::uuid) ON CONFLICT(branch_id,file_hash) DO NOTHING RETURNING id`;
      if(source)for(let offset=0;offset<occurrenceRows.length;offset+=500){
        await tx.$executeRaw`INSERT INTO ssa_occurrence_source_rows(source_id,row_no,data) SELECT ${source.id}::uuid,row_no,data FROM jsonb_to_recordset(${JSON.stringify(occurrenceRows.slice(offset,offset+500))}::jsonb) r(row_no integer,data jsonb)`;
      }
    }
    if(catalog){
      const key='ssa-warehouse-catalog:'+actor.branchId;
      await tx.$executeRaw`INSERT INTO system_settings(key,"updatedAt",value) VALUES(${key},now(),${JSON.stringify({vehicles:catalog.vehicles,cargo:catalog.cargo})}::jsonb)
        ON CONFLICT(key) DO UPDATE SET "updatedAt"=now(),value=jsonb_build_object('vehicles',(system_settings.value->'vehicles')||(excluded.value->'vehicles'),'cargo',(system_settings.value->'cargo')||(excluded.value->'cargo'))`;
    }
    await audit(tx,actor,'IMPORT','operational',actor.branchId,{catalog:catalog?{vehicles:Object.keys(catalog.vehicles).length,cargo:Object.keys(catalog.cargo).length,warnings:catalog.warnings}:null,source:agenda?'Cli Agendados':'CNPJ BOTICA',count:rows.length,filename:path.basename(originalName)});
  });
  const expiry=String(Date.now()+30*60000);
  return {occurrenceRows:occurrenceRows.length,catalog:catalog?{vehicles:Object.keys(catalog.vehicles).length,cargo:Object.keys(catalog.cargo).length,warnings:catalog.warnings}:null,count:rows.length,rows:rows.slice(0,200),previewHash:[sha256,expiry,signature(expiry)].join('.'),previewLimited:rows.length>200,confirmed:confirm};
}

export async function updateCustomer(actor:Actor,id:string,input:unknown) {
  administrator(actor);parse(uuid,id);
  const p=parse(z.object({procedure:z.string().trim().max(4000),schedulingRequired:z.boolean().nullable(),revision:z.string().min(10).max(64)}).strict(),input);
  return transaction(async tx=>{
    const rows=await tx.$queryRaw<any[]>`UPDATE ssa_customer_procedures SET procedure=${p.procedure},scheduling_required=${p.schedulingRequired},updated_at=clock_timestamp(),user_id=${actor.id}::uuid
      WHERE branch_id=${actor.branchId}::uuid AND id=${id}::uuid AND updated_at::text=${p.revision} RETURNING id`;
    if(!rows.length)throw new ConflictException('Loja indisponível ou atualizada por outro colaborador. Recarregue o cadastro.');
    await audit(tx,actor,'UPDATE','operational',id,{procedure:p.procedure,schedulingRequired:p.schedulingRequired});
    return rows[0];
  });
}

export const productivityDefinitions=[
  {key:'completed',label:'Descargas concluídas',unit:'carretas',formula:'Operações com finished_at na data operacional.'},
  {key:'volumes',label:'Volumes conferidos nas descargas concluídas',unit:'volumes',formula:'Soma de confirmed das operações concluídas na data.'},
  {key:'volumesPerHour',label:'Volumes por hora de descarga',unit:'volumes/h',formula:'Soma de volumes conferidos / soma das horas entre início e conclusão, descontadas pausas registradas.'},
  {key:'unloadMinutes',label:'Tempo médio de descarga',unit:'min',formula:'Média de conclusão menos início menos pausas das operações concluídas.'},
  {key:'yardMinutes',label:'Espera média até iniciar descarga',unit:'min',formula:'Média de início menos chegada das operações concluídas.'},
  {key:'released',label:'Veículos liberados',unit:'veículos',formula:'Operações com released_at na data operacional.'},
] as const;
const goalsSchema=z.array(z.object({metric:z.enum(['completed','volumes','volumesPerHour','unloadMinutes','yardMinutes','released']),target:z.number().finite().min(0).max(100000000),direction:z.enum(['atLeast','atMost'])}).strict()).max(6).refine(rows=>new Set(rows.map(r=>r.metric)).size===rows.length,'Não repita indicadores.');
export async function saveProductivityGoals(actor:Actor,input:unknown) {
  administrator(actor);
  const goals=parse(goalsSchema,input);
  return transaction(async tx=>{
    const key='ssa:goals:'+actor.branchId;
    await tx.setting.upsert({where:{key},create:{key,value:{goals}},update:{value:{goals}}});
    await audit(tx,actor,'UPDATE','operational',actor.branchId,{productivityGoals:goals});
    return {goals};
  });
}
export async function productivity(branch:string,q:any={}):Promise<{day:string;previousDay:string;current:any;previous:any;definitions:typeof productivityDefinitions;series:any[];shifts:any[];heatmap:any[];goals:z.infer<typeof goalsSchema>;scope:string}> {
  const day=checkedDay(q.day), previous=new Date(Date.parse(day)-86400000).toISOString().slice(0,10);
  const from=new Date(Date.parse(day)-29*86400000).toISOString().slice(0,10);
  const [series,releases,shifts,heatmap,goalRow]=await Promise.all([
    db.$queryRaw<any[]>`SELECT (finished_at AT TIME ZONE 'America/Bahia')::date::text AS day,count(*)::int AS completed,coalesce(sum(confirmed),0)::int AS volumes,
      round(sum(confirmed)*3600/nullif(sum(greatest(extract(epoch from finished_at-started_at)-pause_seconds,0)),0),2)::float8 AS "volumesPerHour",
      round(avg(greatest(extract(epoch from finished_at-started_at)-pause_seconds,0))/60,2)::float8 AS "unloadMinutes",
      round(avg(greatest(extract(epoch from started_at-arrived_at),0))/60,2)::float8 AS "yardMinutes"
      FROM ssa_unloading WHERE branch_id=${branch}::uuid AND finished_at>=${from}::date::timestamp AT TIME ZONE 'America/Bahia'
      AND finished_at<(${day}::date+1)::timestamp AT TIME ZONE 'America/Bahia' GROUP BY 1 ORDER BY 1`,
    db.$queryRaw<any[]>`SELECT (released_at AT TIME ZONE 'America/Bahia')::date::text AS day,count(*)::int AS released FROM ssa_unloading
      WHERE branch_id=${branch}::uuid AND released_at>=${from}::date::timestamp AT TIME ZONE 'America/Bahia'
      AND released_at<(${day}::date+1)::timestamp AT TIME ZONE 'America/Bahia' GROUP BY 1`,
    db.$queryRaw<any[]>`SELECT CASE WHEN extract(hour FROM finished_at AT TIME ZONE 'America/Bahia')<6 THEN '00h–06h' WHEN extract(hour FROM finished_at AT TIME ZONE 'America/Bahia')<12 THEN '06h–12h' WHEN extract(hour FROM finished_at AT TIME ZONE 'America/Bahia')<18 THEN '12h–18h' ELSE '18h–24h' END AS shift,
      count(*)::int AS completed,sum(confirmed)::int AS volumes,round(avg(greatest(extract(epoch from finished_at-started_at)-pause_seconds,0))/60,2)::float8 AS minutes
      FROM ssa_unloading WHERE branch_id=${branch}::uuid AND finished_at>=${day}::date::timestamp AT TIME ZONE 'America/Bahia'
      AND finished_at<(${day}::date+1)::timestamp AT TIME ZONE 'America/Bahia' GROUP BY 1 ORDER BY 1`,
    db.$queryRaw<any[]>`SELECT extract(hour FROM finished_at AT TIME ZONE 'America/Bahia')::int AS hour,count(*)::int AS completed,coalesce(sum(confirmed),0)::int AS volumes
      FROM ssa_unloading WHERE branch_id=${branch}::uuid AND finished_at>=${day}::date::timestamp AT TIME ZONE 'America/Bahia'
      AND finished_at<(${day}::date+1)::timestamp AT TIME ZONE 'America/Bahia' GROUP BY 1 ORDER BY 1`,
    db.setting.findUnique({where:{key:'ssa:goals:'+branch}}),
  ]);
  const byDay=new Map(series.map(r=>[r.day,r]));
  for(const release of releases)byDay.set(release.day,{...(byDay.get(release.day)||{day:release.day,completed:0,volumes:0,volumesPerHour:null,unloadMinutes:null,yardMinutes:null}),released:release.released});
  const empty=(d:string)=>({day:d,completed:0,volumes:0,volumesPerHour:null,unloadMinutes:null,yardMinutes:null,released:0});
  const current={...empty(day),...byDay.get(day)},before={...empty(previous),...byDay.get(previous)};
  const savedGoals=goalsSchema.safeParse((goalRow?.value as any)?.goals||[]);
  return {day,previousDay:previous,current,previous:before,definitions:productivityDefinitions,
    series:[...byDay.values()].map(r=>({released:0,...r})).sort((a,b)=>a.day.localeCompare(b.day)),shifts,heatmap,
    goals:savedGoals.success?savedGoals.data:[],scope:'Eventos físicos registrados no portal; turno determinado pelo horário de conclusão em America/Bahia. Dias sem eventos não comprovam funcionamento da operação.'};
}
