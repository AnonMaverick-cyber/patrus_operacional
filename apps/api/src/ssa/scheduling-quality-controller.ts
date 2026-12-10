import { Body, ConflictException, Controller, Get, NotFoundException, Param, Post, Query, Req } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import type { Actor } from '../access';
import { db, transaction } from '../db';
import { parse, uuid, ensure } from '../validation';
import { paging } from './deadlines';
import { towerAccess } from './security';

type Request = Parameters<typeof towerAccess>[0];
type Issue = {fingerprint:string;record_id:string;kind:string;reference:string;severity:string;evidence:string;
  client_id:string|null;visibility_owner:string|null};
const identityKinds = ['CLIENT_CONFLICT','MISSING_TAX','INVALID_TAX','UNREGISTERED'];
const sql = Prisma.sql;
function visible(actor:Actor) {
  return sql`branch_id=${actor.branchId}::uuid AND (visibility_owner IS NULL OR visibility_owner=${actor.id}::uuid)`;
}
const pending = sql`NOT EXISTS (SELECT FROM ssa_scheduling_quality_reviews h WHERE h.branch_id=i.branch_id AND
  (h.fingerprint=i.fingerprint OR h.accepted_fingerprint=i.fingerprint))`;

@Controller('ssa/scheduling-quality')
export class SchedulingQualityController {
  @Get() async list(@Req() req:Request,@Query() q:Record<string,unknown>) {
    const actor=towerAccess(req);
    const {page,pageSize}=paging(q);
    const status=parse(z.enum(['pending','reviewed']).default('pending'),q.status);
    const kind=parse(z.string().max(40).optional(),q.kind);
    const relation=status==='pending'?sql`SELECT fingerprint AS id,kind,severity,reference,evidence,client_id,client_name,
      (SELECT name FROM users WHERE id=i.owner_id) responsible,NULL::text reason,NULL::timestamptz reviewed_at
      FROM ssa_scheduling_quality_issues i WHERE ${visible(actor)} AND ${pending}`
      :sql`SELECT fingerprint AS id,kind,severity,reference,evidence,selected_client_id client_id,
        (SELECT legal_name FROM ssa_scheduling_clients WHERE id=h.selected_client_id) client_name,
        (SELECT name FROM users WHERE id=h.actor_id) responsible,reason,reviewed_at
        FROM ssa_scheduling_quality_reviews h WHERE ${visible(actor)}`;
    const [result]=await db.$queryRaw<{items:Issue[];total:number}[]>`WITH findings AS (${relation}),
      filtered AS (SELECT * FROM findings ${kind?sql`WHERE kind=${kind}`:Prisma.empty})
      SELECT (SELECT count(*)::int FROM filtered) total, ARRAY(SELECT to_jsonb(p) FROM
        (SELECT * FROM filtered ORDER BY reviewed_at DESC,severity,reference,kind,id LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}) p) items`;
    return {...result,page,pageSize};
  }

  @Post(':id/review') async review(@Req() req:Request,@Param('id') id:string,@Body() body:unknown) {
    const actor=towerAccess(req,'approve');
    parse(z.string().regex(/^[0-9a-f]{32}$/),id);
    const {reason,clientId}=parse(z.object({reason:z.string().trim().min(1).max(1000),clientId:uuid.optional()}).strict(),body);
    return transaction(async tx=>{
      const [issue]=await tx.$queryRaw<Issue[]>`SELECT * FROM ssa_scheduling_quality_issues i
        WHERE ${visible(actor)} AND fingerprint=${id} AND ${pending}`;
      if (!issue) throw new ConflictException('A pendência mudou ou já foi revisada. Atualize o painel.');
      let accepted:string|null=null;
      if (clientId) {
        ensure(identityKinds.includes(issue.kind),'Este tipo de revisão não altera o vínculo.');
        const [client]=await tx.$queryRaw`SELECT id FROM ssa_scheduling_clients WHERE branch_id=${actor.branchId}::uuid AND id=${clientId}::uuid` as {id:string}[];
        if (!client) throw new NotFoundException('Cliente não encontrado na filial.');
        await tx.$executeRaw`UPDATE logistics_documents SET scheduling_client_id=${clientId}::uuid
          WHERE branch_id=${actor.branchId}::uuid AND id=${issue.record_id}::uuid`;
        const [conflict]=await tx.$queryRaw<{fingerprint:string}[]>`SELECT fingerprint FROM ssa_scheduling_quality_issues
          WHERE branch_id=${actor.branchId}::uuid AND record_id=${issue.record_id}::uuid AND kind='CLIENT_CONFLICT'`;
        accepted=conflict?.fingerprint??null;
      }
      const inserted=await tx.$executeRaw`INSERT INTO ssa_scheduling_quality_reviews
        (branch_id,fingerprint,accepted_fingerprint,record_id,kind,severity,reference,evidence,previous_client_id,
          selected_client_id,actor_id,reason,visibility_owner)
        VALUES (${actor.branchId}::uuid,${id},${accepted},${issue.record_id}::uuid,${issue.kind},${issue.severity},
          ${issue.reference},${issue.evidence},${issue.client_id}::uuid,${clientId??issue.client_id}::uuid,
          ${actor.id}::uuid,${reason},${issue.visibility_owner}::uuid) ON CONFLICT DO NOTHING`;
      if (!inserted) throw new ConflictException('Pendência já revisada.');
      return {reviewed:true};
    });
  }
}
