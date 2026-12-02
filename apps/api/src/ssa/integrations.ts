import { z } from 'zod';
import { db, transaction } from '../db';
import { Actor,authorize } from '../access';
import {ForbiddenException} from '@nestjs/common';
import { audit } from '../ledger';
import { encryptSecret, decryptSecret } from '../mfa';
import { ensure, parse } from '../validation';
import { readSettings, writeSettings } from './settings';
import { apisulSources } from '../apisul-source';
import { apisulAvailability } from './apisul-availability';

export const apisulUrl='https://novoapisullog.apisul.com.br/VisaoLogistica';
const key=(branch:string)=>'apisul:'+branch;
export async function integrationOptions(branch:string) {
  const row=await db.setting.findUnique({where:{key:key(branch)}});
  return (row?.value||{}) as {enabled?:boolean;username?:string;password?:string;url?:string;mode?:'browser'|'corporate'|'manual'};
}
export async function integrationCredentials(branch:string) {
  const options=await integrationOptions(branch);
  return options.password?{username:options.username!,password:decryptSecret(options.password)}:undefined;
}
async function matchingSummary(branch:string) {
  const [positions,candidates,manual]=await Promise.all([
    db.trackingPosition.findMany({where:{branchId:branch,run:{source:'APISUL'}},select:{trip:true,tractor:true,trailer:true,run:{select:{capturedAt:true}}}}),
    db.$queryRaw<{trip:string;tractors:string[];trailers:string[];drivers:string[];lines:string[]}[]>`SELECT trim(data->>'BB') trip,
      array_remove(array_agg(DISTINCT nullif(data->>'BC','')),NULL) tractors,
      array_remove(array_agg(DISTINCT nullif(data->>'BG',''))||array_agg(DISTINCT nullif(data->>'BH','')),NULL) trailers,
      array_remove(array_agg(DISTINCT nullif(data->>'BD','')),NULL) drivers,array_remove(array_agg(DISTINCT nullif(data->>'BF','')),NULL) lines
      FROM logistics_documents WHERE branch_id=${branch}::uuid AND active AND NOT missing AND NOT historical_only AND nullif(data->>'Y','') IS NULL AND nullif(trim(data->>'BB'),'') IS NOT NULL GROUP BY trim(data->>'BB')`,
    db.$queryRaw<{tracking_trip:string;trip:string;captured_at:Date}[]>`SELECT tracking_trip,trip,captured_at FROM ssa_tracking_matches WHERE branch_id=${branch}::uuid`,
  ]);
  const {matchTracking}=await import('./tracking-service');
  const totals:Record<string,number>={confirmed:0,manual:0,probable:0,conflict:0,unmatched:0};
  for(const p of positions){const selected=manual.find(m=>m.tracking_trip===p.trip&&+m.captured_at===+(p.run.capturedAt||0));totals[matchTracking(p,candidates,selected?.trip).match]++;}
  return {...totals,matched:totals.confirmed+totals.manual,total:positions.length,scope:'Posições Apisul atuais comparadas às viagens Benner abertas'};
}
export async function integrationStatus(actor:Actor) {
  const [options,settings,runs,matches]=await Promise.all([
    integrationOptions(actor.branchId),readSettings(actor.branchId),
    db.trackingRun.findMany({where:{branchId:actor.branchId,source:'APISUL'},orderBy:{createdAt:'desc'},take:20}),
    matchingSummary(actor.branchId),
  ]);
  const last=await db.trackingRun.findFirst({where:{branchId:actor.branchId,source:'APISUL',status:'SUCCESS'},orderBy:{capturedAt:'desc'}});
  const { collector, snapshot } = apisulSources();
  const configured=process.env.APISUL_ENABLED!=='false'&&Boolean(options.mode==='corporate'?snapshot:collector||snapshot);
  const recent=runs.slice(0,4),failures=recent.findIndex(r=>r.status!=='FAILED');
  const delay=settings.apisulMinutes*60000*2**(runs[0]?.status==='FAILED'?(failures<0?recent.length:failures):0);
  const availability=apisulAvailability(options,last,runs.find(run=>run.status!=='RUNNING')||null,settings.apisulMinutes);
  const state=availability.enabled&&runs[0]?.status==='RUNNING'&&availability.state!=='failed'?'running':availability.state;
  return {url:options.url||process.env.APISUL_BASE_URL||apisulUrl,mode:options.mode||(collector?'browser':'corporate'),...availability,state,username:options.username||'',passwordSet:Boolean(options.password),
    available:configured,minutes:settings.apisulMinutes,
    destination:'SALVADOR - SSA',last:last?.capturedAt||null,next:availability.enabled&&runs[0]&&runs[0].status!=='RUNNING'?new Date(+runs[0].createdAt+delay):null,
    lastOrigin:last?.captureOrigin==='BROWSER'?'Coletor autorizado':last?.captureOrigin==='SQLITE'?'Captura SQLite':last?'Origem anterior sem registro':null,
    count:last?.count||0,errors:runs.filter(r=>r.status==='FAILED').length,running:runs[0]?.status==='RUNNING',runs,
    matchingSummary:matches,errorScope:'Últimas 20 execuções Apisul',
    credentialSource:options.password?'Armazenamento criptografado do portal':'Configuração protegida do coletor local'};
}
export async function configureIntegration(actor:Actor,input:unknown) {
  authorize(actor,'operational','edit');if(!['ADMIN','SUPERADMIN'].includes(actor.role))throw new ForbiddenException('Configuração restrita à administração.');
  const p=parse(z.object({enabled:z.boolean(),minutes:z.union([z.literal(5),z.literal(10),z.literal(15),z.literal(30),z.literal(60)]),
    username:z.string().trim().min(1).max(120).optional(),password:z.string().min(1).max(256).optional(),
    url:z.string().url().refine(value=>{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='novoapisullog.apisul.com.br'&&!u.port&&!u.username&&!u.password&&!u.search&&!u.hash&&['/','/VisaoLogistica'].includes(u.pathname);},'Utilize o ambiente Apisul autorizado e já observado pelo coletor.').optional(),
    mode:z.enum(['browser','corporate','manual']).optional()}),input);
  ensure(!p.password||p.username,'Informe o usuário da credencial.');
  if(p.enabled){
    const { collector, snapshot } = apisulSources();
    ensure(p.mode!=='manual','Modo manual não executa sincronização automática.');
    ensure(process.env.APISUL_ENABLED!=='false'&&(collector||snapshot),'Configure o coletor autorizado no servidor antes de ativar.');
    if(p.mode==='browser')ensure(collector,'Configure o worker autorizado no servidor.');
    if(p.mode==='corporate')ensure(snapshot,'Configure a exportação corporativa autorizada no servidor.');
  }
  await transaction(async tx=>{
    const before=await integrationOptions(actor.branchId);
    const value={...before,enabled:p.enabled,...(p.url?{url:p.url}:{}),...(p.mode?{mode:p.mode}:{}),...(p.username?{username:p.username}:{}),...(p.password?{password:encryptSecret(p.password)}:{})};
    await tx.setting.upsert({where:{key:key(actor.branchId)},create:{key:key(actor.branchId),value},update:{value}});
    await writeSettings(actor,{apisulMinutes:p.minutes});
    await audit(tx,actor,'CONFIGURE','apisul',actor.branchId,{enabled:p.enabled,minutes:p.minutes,url:p.url,mode:p.mode,credentialUpdated:Boolean(p.password)});
  });
  return integrationStatus(actor);
}
