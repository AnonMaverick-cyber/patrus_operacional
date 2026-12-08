import { Controller, Get, Post, Query, Req } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { Actor, authorize } from './access';
import { db } from './db';
import { parse } from './validation';

const retiredLinks = ['/pending','/balances','/transfers','/returns','/maintenance','/discrepancies','/collections','/stock'];
export const visibleNotifications = { NOT: retiredLinks.map(link => ({ link: { startsWith: link } })) };

// Severity is derived from the recorded alert category, never fabricated from
// a document or a timer in the browser. Unknown categories remain informational.
const severity=Prisma.sql`CASE WHEN key ~ '^ssa:critical:|^(ssa:)?(overdue|trip_risk|discrepancy):' THEN 'critical'
 WHEN key ~ '^ssa:warning:|^(ssa:)?(due|tomorrow|trip_waiting|stale|tracking|import|maintenance|collection):' THEN 'warning' ELSE 'info' END`;
export async function notificationsCenter(actor:Actor,input:unknown={}) {
 authorize(actor,'notifications');
 const q=parse(z.object({page:z.coerce.number().int().min(1).max(1000000).default(1),pageSize:z.coerce.number().int().min(1).max(100).default(20),
  status:z.enum(['active','unread','read','archived','all']).default('active'),severity:z.enum(['critical','warning','info']).optional()}),input);
 const scope=Prisma.sql`"userId"=${actor.id}::uuid AND "branchId"=${actor.branchId}::uuid AND NOT (${Prisma.join(retiredLinks.map(link => Prisma.sql`starts_with(link, ${link})`), ' OR ')} )`;
 const where=[scope];
 if(q.status!=='all')where.push(Prisma.sql`archived=${q.status==='archived'}`);
 if(['unread','read'].includes(q.status))where.push(Prisma.sql`read=${q.status==='read'}`);
 if(q.severity)where.push(Prisma.sql`(${severity})=${q.severity}`);
 const [rows,[total],[unread]]=await Promise.all([
  db.$queryRaw<any[]>(Prisma.sql`SELECT id,title,message,link,read,archived,"createdAt",${severity} severity FROM notifications WHERE ${Prisma.join(where,' AND ')} ORDER BY "createdAt" DESC,id LIMIT ${q.pageSize} OFFSET ${(q.page-1)*q.pageSize}`),
  db.$queryRaw<{n:number}[]>(Prisma.sql`SELECT count(*)::int n FROM notifications WHERE ${Prisma.join(where,' AND ')}`),
  db.$queryRaw<{n:number}[]>(Prisma.sql`SELECT count(*)::int n FROM notifications WHERE ${scope} AND NOT read AND NOT archived`),
 ]);
 return {rows,total:total.n,unread:unread.n,page:q.page,pageSize:q.pageSize};
}
export async function readAllNotifications(actor:Actor) {
 authorize(actor,'notifications');
 return db.notification.updateMany({where:{...visibleNotifications,userId:actor.id,branchId:actor.branchId,archived:false,read:false},data:{read:true}});
}
export async function archiveReadNotifications(actor:Actor) {
 authorize(actor,'notifications');
 return db.notification.updateMany({where:{...visibleNotifications,userId:actor.id,branchId:actor.branchId,archived:false,read:true},data:{archived:true}});
}
@Controller('notifications-center')
export class NotificationsCenterController {
 @Get() list(@Req() r:any,@Query() q:any){return notificationsCenter(r.actor,q);}
 @Post('read-all') readAll(@Req() r:any){return readAllNotifications(r.actor);}
 @Post('archive-read') archiveRead(@Req() r:any){return archiveReadNotifications(r.actor);}
}
