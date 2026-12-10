import { Controller, Get, Query, Req } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { db } from '../db';
import { parse } from '../validation';
import { paging } from './deadlines';
import { towerAccess } from './security';

const sources = z.enum(['work', 'client', 'appointment', 'rule']);

export async function schedulingAudit(branch: string, query: Record<string, unknown>) {
  const {page, pageSize} = paging(query);
  const source = query.source ? parse(sources, query.source) : null;
  const events = {
    work: Prisma.sql`SELECT 'work' AS source, w.document_id::text||'/'||w.version AS id,
      w.created_at, w.actor_name AS author, d.data->>'E' AS reference, w.action, w.current->>'status' AS value
      FROM ssa_scheduling_work_events w JOIN logistics_documents d ON d.id=w.document_id
      WHERE w.branch_id=${branch}::uuid`,
    client: Prisma.sql`SELECT 'client' AS source, h.client_id::text||'/'||h.version AS id,
      h.changed_at AS created_at, u.name AS author, h.after_data->>'legal_name' AS reference,
      CASE WHEN h.version=1 THEN 'create' ELSE 'update' END AS action, h.after_data->>'status' AS value
      FROM ssa_scheduling_clients_history h JOIN users u ON u.id=h.actor_id WHERE h.branch_id=${branch}::uuid`,
    appointment: Prisma.sql`SELECT 'appointment' AS source, e.seq::text AS id, e.created_at,
      u.name AS author, e.detail->>'id' AS reference, e.kind AS action, e.detail->>'status' AS value
      FROM ssa_events e JOIN users u ON u.id=e.user_id
      WHERE e.branch_id=${branch}::uuid AND e.kind IN ('appointment_created','appointment_changed')`,
    rule: Prisma.sql`SELECT 'rule' AS source, a.id::text, a."createdAt" AS created_at,
      u.name AS author, a."recordId" AS reference, a.action, a.after->>'classification' AS value
      FROM audit_logs a LEFT JOIN users u ON u.id=a."userId"
      WHERE a."branchId"=${branch}::uuid AND a.module='scheduling-rules'`,
  };
  const selected = source ? events[source] : Prisma.join(Object.values(events), ' UNION ALL ');
  const rows = await db.$queryRaw<unknown[]>(Prisma.sql`SELECT * FROM (${selected}) events
    ORDER BY created_at DESC, source, id LIMIT ${pageSize+1} OFFSET ${(page-1)*pageSize}`);
  return { rows: rows.slice(0,pageSize), hasNext: rows.length > pageSize };
}

@Controller('ssa/scheduling-audit')
export class SchedulingAuditController {
  @Get() list(@Req() req: any, @Query() query: Record<string, unknown>) {
    return schedulingAudit(towerAccess(req,'approve').branchId,query);
  }
}
