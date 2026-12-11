import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { authorize, can, type Actor } from '../access';
import { db, transaction } from '../db';
import { audit } from '../ledger';
import { ensure, parse } from '../validation';
import { schedulingDocuments } from './scheduling-queue';

const kinds = z.enum(['changed','client','user']);
const ruleSchema = z.strictObject({
  kind: kinds, name: z.string().trim().min(1).max(100), description: z.string().trim().max(500),
  enabled: z.boolean(), priority: z.enum(['normal','alta']), reviewer: z.uuid().nullable(),
  revision: z.number().int().nonnegative(),
});
type Rule = z.infer<typeof ruleSchema>;
const titles = { changed:'Documento acompanhado alterado', client:'Cliente não identificado', user:'Usuário da origem não identificado' };

export async function automationSettings(actor: Actor) {
  authorize(actor,'settings','edit');
  const [stored, users] = await Promise.all([
    db.$queryRaw<Rule[]>`SELECT kind,name,description,enabled,priority,reviewer,revision
      FROM ssa_scheduling_automation WHERE branch_id=${actor.branchId}::uuid`,
    db.user.findMany({where:{branchId:actor.branchId,active:true,pendingApproval:false}, orderBy:{name:'asc'}}),
  ]);
  return { rules:kinds.options.map(kind => stored.find(r => r.kind===kind) ?? {
    kind,name:titles[kind],description:'',enabled:false,priority:'normal',reviewer:null,revision:0,
  }), users:users.filter(u=>can(u,'operational')).map(({id,name})=>({id,name})) };
}

export async function configureAutomation(actor: Actor, input: unknown) {
  authorize(actor,'settings','edit');
  const r = parse(ruleSchema,input);
  ensure(r.kind==='changed' ? r.reviewer===null : !!r.reviewer,'Confira o responsável pela regra.');
  return transaction(async tx=>{
    if (r.reviewer) {
      const user = await tx.user.findFirst({where:{id:r.reviewer,branchId:actor.branchId,active:true,pendingApproval:false}});
      ensure(user && can(user,'operational'),'Responsável indisponível nesta filial.');
    }
    const [before] = await tx.$queryRaw<Rule[]>`SELECT kind,name,description,enabled,priority,reviewer,revision
      FROM ssa_scheduling_automation WHERE branch_id=${actor.branchId}::uuid AND kind=${r.kind} FOR UPDATE`;
    if ((before?.revision ?? 0)!==r.revision) throw new ConflictException('Regra alterada. Recarregue a configuração.');
    const count = await tx.$executeRaw`INSERT INTO ssa_scheduling_automation
      (branch_id,kind,name,description,enabled,priority,reviewer,revision)
      VALUES (${actor.branchId}::uuid,${r.kind},${r.name},${r.description},${r.enabled},${r.priority},${r.reviewer}::uuid,${r.revision+1})
      ON CONFLICT (branch_id,kind) DO UPDATE SET name=excluded.name,description=excluded.description,
      enabled=excluded.enabled,priority=excluded.priority,reviewer=excluded.reviewer,revision=excluded.revision
      WHERE ssa_scheduling_automation.revision=${r.revision}`;
    if (!count) throw new ConflictException('Regra alterada. Recarregue a configuração.');
    const after = {...r,revision:r.revision+1};
    await audit(tx,actor,'UPDATE','scheduling-automation',r.kind,after,before);
    return after;
  });
}

export async function runSchedulingAutomation(branch: string) {
  return db.$transaction(async tx=>{
    const review = await tx.$queryRaw<unknown[]>`SELECT 1 FROM ssa_scheduling_automation
      WHERE branch_id=${branch}::uuid AND enabled AND kind IN ('client','user') LIMIT 1`;
    if (review.length) {
      const documents = await schedulingDocuments(tx,branch);
      await tx.$executeRaw(Prisma.sql`${documents}, candidates AS (
        SELECT 'client' kind, id::text || ':' || md5(coalesce(cnpj,'')) event_key, id,
          coalesce(recipient,number,id::text) detail FROM documents WHERE match<>'identified'
        UNION ALL
        SELECT DISTINCT ON (coalesce("userKey",'missing:'||id::text)) 'user',
          CASE WHEN "userKey" IS NULL THEN 'missing:'||id::text ELSE 'login:'||md5("userKey") END,
          id, coalesce("sourceUser",'Usuário ausente · '||coalesce(number,id::text))
        FROM documents WHERE "sourceUserRule"='UNCLASSIFIED'
      )
      INSERT INTO ssa_scheduling_automation_events
        (branch_id,kind,event_key,document_id,recipient,rule_name,revision,priority,detail)
      SELECT r.branch_id,r.kind,c.event_key,c.id,r.reviewer,r.name,r.revision,r.priority,c.detail
      FROM candidates c JOIN ssa_scheduling_automation r ON r.kind=c.kind
      WHERE r.branch_id=${branch}::uuid AND r.enabled ORDER BY r.kind,c.event_key
      ON CONFLICT (branch_id,kind,event_key) DO NOTHING`);
    }
    return tx.$executeRaw`WITH delivered AS (
      UPDATE ssa_scheduling_automation_events SET delivered_at=clock_timestamp()
      WHERE branch_id=${branch}::uuid AND delivered_at IS NULL RETURNING *
    ) INSERT INTO notifications (id,"branchId","userId",key,title,message,link)
      SELECT gen_random_uuid(),e.branch_id,e.recipient,'scheduling-automation:'||e.id,e.rule_name,
        'Consulte o alerta na central de agendamento.','/operacional/agendamento/automacoes'
      FROM delivered e JOIN users u ON u.id=e.recipient
      WHERE u.active AND NOT u."pendingApproval" AND u.role<>'MONITOR'
        AND u.preferences #>> '{notifications,enabled}' IS DISTINCT FROM 'false'
      ON CONFLICT ("userId",key) DO NOTHING`;
  },{timeout:30000});
}

export async function automationHistory(actor:Actor, query:unknown) {
  authorize(actor,'operational');
  const f = parse(z.strictObject({kind:kinds.optional(),unread:z.literal('1').optional(),
    before:z.string().regex(/^[1-9][0-9]{0,17}$/).optional()}),query);
  const rows = await db.$queryRaw<{id:string}[]>(Prisma.sql`SELECT e.id::text,kind,document_id,rule_name,
    detail,revision,priority,occurred_at,delivered_at,(read_at IS NOT NULL OR coalesce(n.read,false)) AS read
    FROM ssa_scheduling_automation_events e LEFT JOIN notifications n
      ON n."userId"=e.recipient AND n.key='scheduling-automation:'||e.id
    WHERE branch_id=${actor.branchId}::uuid AND recipient=${actor.id}::uuid AND delivered_at IS NOT NULL
    ${f.kind ? Prisma.sql`AND kind=${f.kind}` : Prisma.empty}
    ${f.unread ? Prisma.sql`AND read_at IS NULL AND NOT coalesce(n.read,false)` : Prisma.empty}
    ${f.before ? Prisma.sql`AND e.id<${f.before}::bigint` : Prisma.empty}
    ORDER BY e.id DESC LIMIT 31`);
  return {items:rows.slice(0,30),before:rows.length>30 ? rows[29].id : null};
}

export async function readAutomationAlert(actor:Actor, id:string) {
  authorize(actor,'operational');
  parse(z.string().regex(/^[1-9][0-9]{0,17}$/),id);
  return transaction(async tx=>{
    const count = await tx.$executeRaw`UPDATE ssa_scheduling_automation_events SET read_at=coalesce(read_at,now())
      WHERE branch_id=${actor.branchId}::uuid AND recipient=${actor.id}::uuid AND id=${id}::bigint AND delivered_at IS NOT NULL`;
    if (!count) throw new NotFoundException('Alerta não encontrado.');
    await tx.notification.updateMany({where:{branchId:actor.branchId,userId:actor.id,key:'scheduling-automation:'+id},data:{read:true}});
    return {read:true};
  });
}
