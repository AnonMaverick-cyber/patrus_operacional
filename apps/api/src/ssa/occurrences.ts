import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {db,transaction} from '../db';
import {Actor,authorize} from '../access';
import {parse,ensure} from '../validation';
import {audit} from '../ledger';
const rule=z.object({original:z.string().trim().min(1).max(1000),category:z.string().trim().min(1).max(100)}).strict();
export async function occurrenceCategories(branch:string){const p=await db.setting.findUnique({where:{key:'ssa-occurrence-categories:'+branch}});return {rules:z.array(rule).parse(p?.value||[])};}
export async function saveOccurrenceCategories(a:Actor,input:unknown){
 authorize(a,'operational','approve');const p=parse(z.object({rules:z.array(rule).max(1000)}).strict(),input);
 ensure(new Set(p.rules.map(r=>r.original)).size===p.rules.length,'Ocorrência duplicada na categorização.');
 return transaction(async tx=>{const key='ssa-occurrence-categories:'+a.branchId;await tx.setting.upsert({where:{key},create:{key,value:p.rules},update:{value:p.rules}});await audit(tx,a,'CONFIGURE','occurrence-categories',a.branchId,p);return p;});
}
export async function occurrenceAnalytics(branch:string,dimension:unknown='occurrence'){
 const dimensions:Record<string,Prisma.Sql>={occurrence:Prisma.sql`occurrence`,branch:Prisma.sql`data->>'AE'`,customer:Prisma.sql`data->>'N'`,category:Prisma.sql`coalesce(category,'Sem categoria')`};
 ensure(Object.hasOwn(dimensions,String(dimension)),'Agrupamento de ocorrências inválido.');
 const rows=await db.$queryRaw<any[]>(Prisma.sql`WITH source AS(SELECT d.id,d.data,nullif(d.data->>'AL','') occurrence,
  (SELECT r->>'category' FROM jsonb_array_elements(coalesce((SELECT value FROM system_settings WHERE key=${'ssa-occurrence-categories:'+branch}),'[]'::jsonb)) r WHERE r->>'original'=d.data->>'AL' LIMIT 1) category,
  (SELECT CASE WHEN t.status='resolved' THEN t.created_at END FROM ssa_treatments t WHERE t.document_id=d.id ORDER BY t.created_at DESC,t.id DESC LIMIT 1) resolved_at
  FROM logistics_documents d WHERE d.branch_id=${branch}::uuid AND active AND nullif(d.data->>'AL','') IS NOT NULL)
  SELECT coalesce(${dimensions[String(dimension)]},'Não informado') label,count(*)::int documents,sum((data->>'AI')::int)::int volumes,
   count(*) FILTER(WHERE resolved_at IS NOT NULL)::int resolved,
   round(avg(extract(epoch FROM resolved_at-((nullif(data->>'AM',''))::timestamp AT TIME ZONE 'America/Bahia'))/3600)
    FILTER(WHERE resolved_at>=((nullif(data->>'AM',''))::timestamp AT TIME ZONE 'America/Bahia')),1)::float8 AS "resolutionHours"
  FROM source GROUP BY 1 ORDER BY documents DESC,label LIMIT 100`);
 return {rows,dimension,scope:'Documentos ativos com ocorrência original na última base; até 100 grupos. Resolução significa tratamento interno registrado como resolvido. Tempo calculado somente quando a data original da ocorrência é conhecida.'};
}
