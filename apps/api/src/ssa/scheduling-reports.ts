import { Controller, Get, Query, Req } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { db } from '../db';
import { schedulingFilters } from './scheduling-queue-filters';
import { queueRelation } from './scheduling-queue';
import { towerAccess } from './security';

@Controller('ssa/scheduling-reports')
export class SchedulingReportsController {
  @Get() async reports(@Req() req:Parameters<typeof towerAccess>[0], @Query() query:Record<string,unknown>) {
    const actor=towerAccess(req);
    const filters=schedulingFilters(actor,{programmed:'all',...query});
    return db.$transaction(async tx=>{
      const relation=await queueRelation(tx,actor,filters);
      const [report]=await tx.$queryRaw<Record<string,unknown>[]>(Prisma.sql`${relation}
        SELECT count(*)::int AS total,
          count(*) FILTER (WHERE programmed)::int AS programmed,
          count(*) FILTER (WHERE type='CTE')::int AS cte,
          count(*) FILTER (WHERE type='RPS')::int AS rps,
          count(*) FILTER (WHERE match<>'identified')::int AS unidentified,
          count(*) FILTER (WHERE status IS NULL)::int AS unclassified,
          count(*) FILTER (WHERE NOT terminal AND "ownerId" IS NULL)::int AS available,
          count(*) FILTER (WHERE NOT terminal AND "ownerId" IS NOT NULL)::int AS assigned,
          count(*) FILTER (WHERE terminal)::int AS completed,
          count(DISTINCT "customerId")::int AS customers,
          (SELECT count(*)::int FROM ssa_scheduling_clients WHERE branch_id=${actor.branchId}::uuid AND status='ACTIVE') AS active_clients,
          ARRAY(SELECT to_jsonb(s) FROM (SELECT status,"statusLabel", count(*)::int AS total FROM filtered GROUP BY status,"statusLabel" ORDER BY total DESC,status) s) AS statuses,
          ARRAY(SELECT to_jsonb(c) FROM (SELECT "customerId" AS id,"customerName" AS name,count(*)::int AS total FROM filtered
            WHERE "customerId" IS NOT NULL GROUP BY "customerId","customerName" ORDER BY total DESC,name,id LIMIT 20) c) AS clients,
          ARRAY(SELECT to_jsonb(u) FROM (SELECT "sourceUser" AS name,count(*)::int AS total FROM filtered
            WHERE "sourceUser" IS NOT NULL GROUP BY "sourceUser" ORDER BY total DESC,name LIMIT 20) u) AS users
        FROM filtered`);
      const activity=await tx.$queryRaw`SELECT (w.created_at AT TIME ZONE 'America/Bahia')::date::text AS day,
        count(*)::int AS events,count(*) FILTER(WHERE action='claim')::int AS claimed,
        count(*) FILTER(WHERE action='transfer')::int AS transferred
        FROM ssa_scheduling_work_events w WHERE branch_id=${actor.branchId}::uuid
        AND w.created_at >= (((now() AT TIME ZONE 'America/Bahia')::date - 29)::timestamp AT TIME ZONE 'America/Bahia')
        GROUP BY 1 ORDER BY 1 DESC`;
      const imports=await tx.$queryRaw`SELECT (published_at AT TIME ZONE 'America/Bahia')::date::text AS day,
        count(*)::int AS batches FROM data_import_batches WHERE branch_id=${actor.branchId}::uuid AND published_at >=
        (((now() AT TIME ZONE 'America/Bahia')::date - 29)::timestamp AT TIME ZONE 'America/Bahia')
        GROUP BY 1 ORDER BY 1 DESC`;
      return {...report,activity,imports};
    },{isolationLevel:'RepeatableRead',timeout:30000});
  }
}
