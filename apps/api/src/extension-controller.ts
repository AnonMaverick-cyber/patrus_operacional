import {
  Controller,
  Get,
  Post,
  Patch,
  Req,
  Param,
  Body,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { Operations } from './operations';
import { ReturnWorkflow } from './returns';
import { db, transaction } from './db';
import { authorize, scope, safeUser } from './access';
import { parse, uuid, ensure } from './validation';
import { syncNotifications } from './notifications';
import { audit } from './ledger';
import { Queries } from './queries';
import { reportCatalog } from './report-catalog';
import { can } from './access';
@Controller()
export class ExtensionController {
  @Get('reports/catalog') catalog(@Req() r: any) {
    authorize(r.actor, 'reports');
    return reportCatalog.filter((d) => can(r.actor, d.module));
  }
  private operations = new Operations();
  @Patch('operations/:kind/:id') edit(
    @Req() r: any,
    @Param('kind') kind: string,
    @Param('id') id: string,
    @Body() data: any,
  ) {
    return this.operations.edit(r.actor, kind, parse(uuid, id), data, r.get('idempotency-key'));
  }
  @Post('operations/:kind/:id/cancel') cancel(
    @Req() r: any,
    @Param('kind') kind: string,
    @Param('id') id: string,
    @Body() data: any,
  ) {
    ensure(['dispatches', 'transfers'].includes(kind), 'Tipo inválido.');
    return this.operations.cancel(
      r.actor,
      kind,
      parse(uuid, id),
      data.note,
      r.get('idempotency-key'),
    );
  }
  @Post('returns/:id/dispatch') depart(@Req() r: any, @Param('id') id: string) {
    return new ReturnWorkflow().dispatch(r.actor, parse(uuid, id), r.get('idempotency-key'));
  }
  @Post('returns/:id/cancel') cancelReturn(
    @Req() r: any,
    @Param('id') id: string,
    @Body() data: any,
  ) {
    return new ReturnWorkflow().cancel(
      r.actor,
      parse(uuid, id),
      data.note,
      r.get('idempotency-key'),
    );
  }
  @Post('stock-actions') stock(@Req() r: any, @Body() data: any) {
    return this.operations.stockRequest(r.actor, data, r.get('idempotency-key'));
  }
  @Post('stock-actions/:id/approve') stockApprove(
    @Req() r: any,
    @Param('id') id: string,
    @Body() data: any,
  ) {
    ensure(typeof data.approve === 'boolean', 'Informe a decisão.');
    return this.operations.stockApprove(
      r.actor,
      parse(uuid, id),
      data.approve,
      r.get('idempotency-key'),
    );
  }
  @Post('liability-adjustments') liability(@Req() r: any, @Body() data: any) {
    return this.operations.liabilityRequest(r.actor, data, r.get('idempotency-key'));
  }
  @Post('liability-adjustments/:id/approve') liabilityApprove(
    @Req() r: any,
    @Param('id') id: string,
    @Body() data: any,
  ) {
    ensure(typeof data.approve === 'boolean', 'Informe a decisão.');
    return this.operations.liabilityApprove(
      r.actor,
      parse(uuid, id),
      data.approve,
      r.get('idempotency-key'),
    );
  }
  @Post('maintenance') maintenance(@Req() r: any, @Body() data: any) {
    return this.operations.maintenance(r.actor, data, r.get('idempotency-key'));
  }
  @Post('maintenance/:id') maintenanceUpdate(
    @Req() r: any,
    @Param('id') id: string,
    @Body() data: any,
  ) {
    return this.operations.maintenanceUpdate(
      r.actor,
      parse(uuid, id),
      data,
      r.get('idempotency-key'),
    );
  }
  @Get('profiles/:kind/:id') async profile(
    @Req() r: any,
    @Param('kind') kind: string,
    @Param('id') id: string,
  ) {
    parse(uuid, id);
    ensure(['drivers', 'vehicles', 'jacks'].includes(kind), 'Cadastro inválido.');
    authorize(r.actor, kind);
    const model = kind === 'drivers' ? db.driver : kind === 'vehicles' ? db.vehicle : db.palletJack;
    const entity: any = await (model as any).findUniqueOrThrow({ where: { id } });
    scope(r.actor, entity.branchId);
    if (kind === 'jacks')
      return {
        entity,
        movements: await db.jackMovement.findMany({
          where: { jackId: id },
          orderBy: { createdAt: 'desc' },
        }),
        maintenance: await db.maintenance.findMany({
          where: { jackId: id },
          orderBy: { dueDate: 'desc' },
        }),
      };
    const dispatches = await db.dispatch.findMany({
      where: {
        branchId: r.actor.branchId,
        ...(kind === 'drivers' ? { driverId: id } : { vehicleId: id }),
      },
      include: { driver: true, vehicle: true, items: { include: { palletType: true } } },
      orderBy: { date: 'desc' },
    });
    const docs = dispatches.map((d) => d.id);
    const obligations = await db.obligation.findMany({
      where: { documentId: { in: docs } },
      include: { palletType: true },
    });
    const returns = await db.returnDocument.findMany({
      where: { allocations: { some: { obligation: { documentId: { in: docs } } } } },
      include: { allocations: { include: { obligation: true } } },
      orderBy: { date: 'desc' },
    });
    const collections = await db.collection.findMany({
      where: {
        branchId: r.actor.branchId,
        kind: 'DRIVER',
        counterpartyId: { in: [...new Set(dispatches.map((d) => d.driverId))] },
      },
      include: { history: true },
      orderBy: { createdAt: 'desc' },
    });
    return {
      entity,
      dispatches,
      equipment:kind==='drivers' && can(r.actor,'jacks') ? await db.jackMovement.findMany({where:{branchId:entity.branchId,driverId:id},include:{jack:{select:{code:true}}},orderBy:{createdAt:'desc'}}):[],
      obligations,
      returns,
      collections,
      summary: {
        delivered: obligations.reduce((s, o) => s + o.confirmed, 0),
        returned: obligations.reduce((s, o) => s + o.settled, 0),
        pending: obligations.reduce((s, o) => s + o.confirmed - o.settled, 0),
        overdue: obligations
          .filter((o) => o.dueDate < new Date())
          .reduce((s, o) => s + o.confirmed - o.settled, 0),
        qualityPending: obligations.reduce((s, o) => s + o.qualityPending, 0),
        vehicles: [...new Set(dispatches.map((d) => d.vehicle.plate))],
        lastDispatch: dispatches[0]?.date,
        lastReturn: returns.find((d) => d.status === 'RECEIVED')?.receivedAt,
      },
    };
  }
  @Post('users/:id/mfa-reset') async resetMfa(
    @Req() r: any,
    @Param('id') id: string,
    @Body() data: any,
  ) {
    authorize(r.actor, 'users', 'users');
    ensure(data.reason?.trim().length >= 10, 'Justifique a recuperação do autenticador.');
    return transaction(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: parse(uuid, id) } });
      scope(r.actor, user.branchId);
      ensure(
        r.actor.role === 'SUPERADMIN' || !['ADMIN', 'SUPERADMIN'].includes(user.role),
        'Conta administrativa protegida.',
      );
      await tx.user.update({
        where: { id },
        data: {
          mfaSecret: null,
          mfaPendingSecret: null,
          mfaLastStep: null,
          version: { increment: 1 },
        },
      });
      await tx.session.deleteMany({ where: { userId: id } });
      await audit(tx, r.actor, 'MFA_ADMIN_RESET', 'users', id, undefined, undefined, data.reason);
      return { ok: true };
    });
  }
}
