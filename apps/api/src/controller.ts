import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Body,
  Req,
  Res,
  UseInterceptors,
  UploadedFile,
  ForbiddenException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import QRCode from 'qrcode';
import { db, transaction } from './db';
import { authorize, scope, Actor, can } from './access';
import { globalSearch } from './ssa/search';
import { Ledger, audit, notify } from './ledger';
import { Queries } from './queries';
import { Catalog } from './catalog';
import {undoImport} from './incremental';
import { Imports } from './imports';
import { Reports } from './reports';
import { Compensations } from './compensations';
import { config } from './config';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { syncNotifications as synchronizeNotifications } from './notifications';
import { ensure, parse, uuid } from './validation';
const upload = FileInterceptor('file', {
  limits: { fileSize: config.maxUpload, files: 1, fields: 10 },
});
@ApiTags('Operação SSA')
@Controller()
export class PortalController {
  private ledger = new Ledger();
  private queries = new Queries();
  private catalog = new Catalog();
  private imports = new Imports();
  private reports = new Reports();
  @Get('health') async health() {
    await db.$queryRaw`SELECT 1`;
    return { status: 'ok', database: 'connected' };
  }
  @Get('dashboard') dashboard(@Req() r: any, @Query() q: any) {
    return this.queries.dashboard(r.actor, q);
  }
  @Get('obligations') obligations(@Req() r: any, @Query() q: any) {
    return this.queries.obligations(r.actor, q);
  }
  @Get('stock') stock(@Req() r: any) {
    return this.queries.stock(r.actor);
  }
  @Get('balances') balances(@Req() r: any, @Query() q: any) {
    return this.queries.branchBalances(r.actor, q.asOf, q.palletTypeId);
  }
  @Post('dispatches') dispatch(@Req() r: any, @Body() b: any) {
    return this.ledger.dispatch(r.actor, b, r.get('idempotency-key'));
  }
  @Post('transfers') transfer(@Req() r: any, @Body() b: any) {
    return this.ledger.transfer(r.actor, b, r.get('idempotency-key'));
  }
  @Post('transfers/:id/receive') receive(@Req() r: any, @Param('id') id: string, @Body() b: any) {
    return this.ledger.receive(r.actor, parse(uuid, id), b, r.get('idempotency-key'));
  }
  @Post('returns') returns(@Req() r: any, @Body() b: any) {
    return this.ledger.return(r.actor, b, r.get('idempotency-key'));
  }
  @Post('returns/:id/receive') returnReceive(
    @Req() r: any,
    @Param('id') id: string,
    @Body() b: any,
  ) {
    return this.ledger.confirmReturn(r.actor, parse(uuid, id), b, r.get('idempotency-key'));
  }
  @Post('discrepancies/:id/resolve') resolve(
    @Req() r: any,
    @Param('id') id: string,
    @Body() b: any,
  ) {
    return this.ledger.resolve(r.actor, parse(uuid, id), b, r.get('idempotency-key'));
  }
  @Post('adjustments') adjust(@Req() r: any, @Body() b: any) {
    return this.ledger.adjustment(r.actor, b, r.get('idempotency-key'));
  }
  @Post('adjustments/:id/approve') approve(@Req() r: any, @Param('id') id: string, @Body() b: any) {
    ensure(typeof b.approve === 'boolean', 'Informe a decisão.');
    return this.ledger.approveAdjustment(
      r.actor,
      parse(uuid, id),
      b.approve,
      r.get('idempotency-key'),
    );
  }
  @Post('operations/:id/reverse') reverse(@Req() r: any, @Param('id') id: string, @Body() b: any) {
    return this.ledger.reverse(r.actor, parse(uuid, id), b.note, r.get('idempotency-key'));
  }
  @Post('catalog/:type') save(@Req() r: any, @Param('type') type: string, @Body() b: any) {
    return this.catalog.save(r.actor, type, b);
  }
  @Patch('catalog/:type/:id') edit(
    @Req() r: any,
    @Param('type') type: string,
    @Param('id') id: string,
    @Body() b: any,
  ) {
    return this.catalog.save(r.actor, type, b, parse(uuid, id));
  }
  @Post('users') createUser(@Req() r: any, @Body() b: any) {
    return this.catalog.user(r.actor, b);
  }
  @Patch('users/:id') editUser(@Req() r: any, @Param('id') id: string, @Body() b: any) {
    return this.catalog.user(r.actor, b, parse(uuid, id));
  }
  @Post('users/:id/reset') resetUser(@Req() r: any, @Param('id') id: string) {
    return this.catalog.resetUser(r.actor, parse(uuid, id));
  }
  @Get('settings') settings(@Req() r: any) {
    return this.catalog.settings(r.actor);
  }
  @Post('settings') saveSettings(@Req() r: any, @Body() b: any) {
    return this.catalog.updateSettings(r.actor, b);
  }
  @Post('jacks/:id/movement') jackMovement(@Req() r: any, @Param('id') id: string, @Body() b: any) {
    return this.catalog.jackMovement(r.actor, parse(uuid, id), b, r.get('idempotency-key'));
  }
  @Get('jacks/:id/qr') async qr(@Req() r: any, @Param('id') id: string, @Res() res: Response) {
    authorize(r.actor, 'jacks');
    const jack = await db.palletJack.findUniqueOrThrow({ where: { id: parse(uuid, id) } });
    scope(r.actor, jack.branchId);
    res
      .type('image/svg+xml')
      .send(await QRCode.toString(`${config.url}/jacks?equipment=${jack.id}`, { type: 'svg', width: 512, margin: 4 }));
  }
  @Post('collections') collection(@Req() r: any, @Body() b: any) {
    return this.catalog.collection(r.actor, b);
  }
  @Post('compensations') compensation(@Req() r: any, @Body() b: any) {
    return new Compensations().request(r.actor, b, r.get('idempotency-key'));
  }
  @Post('compensations/:id/approve') compensationApprove(
    @Req() r: any,
    @Param('id') id: string,
    @Body() b: any,
  ) {
    ensure(typeof b.approve === 'boolean', 'Informe a decisão.');
    return new Compensations().approve(
      r.actor,
      parse(uuid, id),
      b.approve,
      r.get('idempotency-key'),
    );
  }
  @Post('collections/:id/history') collectionHistory(
    @Req() r: any,
    @Param('id') id: string,
    @Body() b: any,
  ) {
    return this.catalog.collectionUpdate(r.actor, parse(uuid, id), b);
  }
  @Post('notifications/:id') async notification(
    @Req() r: any,
    @Param('id') id: string,
    @Body() b: any,
  ) {
    authorize(r.actor, 'notifications');
    return db.notification.updateMany({
      where: { id: parse(uuid, id), userId: r.actor.id, branchId: r.actor.branchId },
      data: {
        ...(typeof b.read === 'boolean' ? { read: b.read } : {}),
        ...(typeof b.archived === 'boolean' ? { archived: b.archived } : {}),
      },
    });
  }
  @Post('notifications/sync/check') async syncNotifications(@Req() r: any) {
    authorize(r.actor, 'notifications');
    return synchronizeNotifications(r.actor);
  }
  @Get('reports/export') async export(@Req() r: any, @Query() q: any, @Res() res: Response) {
    const report = await this.reports.export(r.actor, q);
    res.setHeader('Content-Disposition', `attachment; filename="${report.filename}"`);
    res.type(report.mime).send(report.buffer);
  }
  @Post('imports/sheets') @UseInterceptors(upload) sheets(
    @Req() r: any,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.imports.sheets(r.actor, file, Number((r.body || {}).headerRow || 1));
  }
  @Post('imports/preview') @UseInterceptors(upload) preview(
    @Req() r: any,
    @UploadedFile() file: Express.Multer.File,
    @Body() b: any,
  ) {
    return this.imports.preview(r.actor, file, b);
  }
  @Post('imports/:id/undo') undoBatch(@Req() r:any,@Param('id') id:string,@Body() b:any){return undoImport(r.actor,parse(uuid,id),b.reason,r.get('idempotency-key'));}
  @Post('imports/:id/commit') commit(@Req() r: any, @Param('id') id: string, @Body() b: any) {
    ensure(typeof b.skipInvalid === 'boolean', 'Confirme o tratamento dos erros.');
    return this.imports.commit(r.actor, parse(uuid, id), b.skipInvalid, r.get('idempotency-key'));
  }
  @Get('global-search') globalSearch(@Req() r:any,@Query('q') q:string){
    const allowed=r.actor.branch?.code==='SSA'&&r.actor.role!=='MONITOR'&&can(r.actor,'operational');
    return globalSearch(r.actor,q,allowed);
  }
  @Get('search') async search(@Req() r: any, @Query('q') q: string) {
    ensure(q?.trim().length >= 2, 'Digite pelo menos 2 caracteres.');
    const results = await Promise.all(
      ['dispatches', 'transfers', 'drivers', 'vehicles'].map(async (type) => {
        try {
          const result = await this.queries.list(r.actor, type, { q, limit: 5 });
          return { type, rows: result.rows };
        } catch {
          return { type, rows: [] };
        }
      }),
    );
    return results;
  }
  private async document(actor: Actor, id: string, write = false) {
    parse(uuid, id);
    for (const [model, module, branches] of [
      ['dispatch', 'dispatches', ['branchId']],
      ['transfer', 'transfers', ['originId', 'destinationId']],
      ['returnDocument', 'returns', ['branchId', 'creditorId', 'senderId']],
      ['palletJack', 'jacks', ['branchId']],
      ['collection', 'collections', ['branchId']],
      ['maintenance', 'jacks', ['branchId']],
      ['stockAction', 'stock', ['branchId']],
      ['stockAdjustment', 'stock', ['branchId']],
      ['liabilityAdjustment', 'stock', ['branchId']],
      ['discrepancy', 'transfers', ['branchId']],
    ] as [string, string, string[]][]) {
      const doc = await (db as any)[model].findUnique({ where: { id } });
      if (doc) {
        authorize(actor, module, write ? 'create' : 'view');
        if (actor.role !== 'SUPERADMIN' && !branches.some((f) => doc[f] === actor.branchId))
          throw new ForbiddenException('Documento de outra filial.');
        return doc;
      }
    }
    ensure(false, 'Documento não encontrado.');
  }
  @Get('documents/:id') async details(@Req() r: any, @Param('id') id: string) {
    const doc = await this.document(r.actor, id);
    const [attachments, history] = await Promise.all([
      db.attachment.findMany({
        where: { documentId: id },
        select: { id: true, filename: true, size: true, createdAt: true },
      }),
      db.auditLog.findMany({
        where: { recordId: id, branchId: r.actor.branchId },
        select: { id: true, action: true, createdAt: true, justification: true },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return { document: doc, attachments, history };
  }
  @Post('documents/:id/attachments') @UseInterceptors(upload) async attachment(
    @Req() r: any,
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    await this.document(r.actor, id, true);
    ensure(file, 'Selecione um arquivo.');
    const pdf = file.buffer.subarray(0, 5).toString() === '%PDF-';
    const png = file.buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
    const jpg = file.buffer[0] === 0xff && file.buffer[1] === 0xd8 && file.buffer[2] === 0xff;
    ensure(pdf || png || jpg, 'Anexe somente PDF, PNG ou JPEG válidos.');
    const name = randomUUID();
    await fs.mkdir(config.storage, { recursive: true });
    const target = path.join(config.storage, name);
    await fs.writeFile(target, file.buffer, { mode: 0o600 });
    try {
      if (process.env.FILE_SCANNER_PATH) {
        try {
          const args = JSON.parse(process.env.FILE_SCANNER_ARGS || '[]');
          ensure(
            Array.isArray(args) && args.every((v) => typeof v === 'string'),
            'Configuração de verificação de arquivos inválida.',
          );
          await promisify(execFile)(process.env.FILE_SCANNER_PATH, [...args, target], {
            windowsHide: true,
            timeout: 30000,
          });
        } catch {
          ensure(
            false,
            'O arquivo não foi aprovado pelo verificador corporativo ou o serviço de verificação está indisponível.',
          );
        }
      }
      return await transaction(async (tx) => {
        const a = await tx.attachment.create({
          data: {
            documentId: id,
            branchId: r.actor.branchId,
            filename: path.basename(file.originalname).slice(0, 200),
            path: name,
            mime: pdf ? 'application/pdf' : png ? 'image/png' : 'image/jpeg',
            size: file.size,
            userId: r.actor.id,
          },
        });
        await audit(tx, r.actor, 'ATTACH', 'attachments', id, {
          id: a.id,
          filename: a.filename,
          size: a.size,
        });
        return { id: a.id, filename: a.filename };
      });
    } catch (e) {
      await fs.unlink(target);
      throw e;
    }
  }
  @Get('attachments/:id') async download(
    @Req() r: any,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const a = await db.attachment.findUniqueOrThrow({ where: { id: parse(uuid, id) } });
    await this.document(r.actor, a.documentId);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(a.filename)}`,
    );
    res.type(a.mime).send(await fs.readFile(path.join(config.storage, a.path)));
  }
  @Get('list/:type') list(@Req() r: any, @Param('type') type: string, @Query() q: any) {
    return this.queries.list(r.actor, type, q);
  }
}
