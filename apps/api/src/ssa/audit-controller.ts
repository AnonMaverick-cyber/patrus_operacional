import {
  BadRequestException, Controller, Get, Post, Query, Req, Res, UploadedFile,
  UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { Response } from 'express';
import { config } from '../config';
import { ensure } from '../validation';
import { exportAudits, importAudits, listAuditImports, listAudits } from './audit-service';
import { ImportUploadGuard, towerAccess } from './security';

const limit = 16 * 1024 * 1024;
const unzipLimit = 128 * 1024 * 1024;
const signature = Buffer.from('504b0304', 'hex');

async function verifyWorkbook(file: Express.Multer.File | undefined) {
  ensure(file?.buffer && /\.xlsx$/i.test(file.originalname) && file.buffer.length <= limit,
    'Selecione uma planilha XLSX de até 16 MB.');
  ensure(file.buffer.subarray(0, 4).equals(signature), 'O arquivo não é uma planilha XLSX válida.');
  let parts: { uncompressedSize: number }[];
  try {
    const archive = await require('unzipper').Open.buffer(file.buffer);
    parts = archive.files;
  } catch {
    throw new BadRequestException('Não foi possível abrir a planilha. Exporte o arquivo novamente.');
  }
  ensure(parts.length <= 500 && parts.every(part => Number.isSafeInteger(part.uncompressedSize) && part.uncompressedSize >= 0)
    && parts.reduce((total, part) => total + part.uncompressedSize, 0) <= unzipLimit,
  'A planilha excede os limites de descompactação.');

  if (config.scanner) {
    const directory = await mkdtemp(path.join(tmpdir(), 'patrus-audit-'));
    const target = path.join(directory, 'auditoria.xlsx');
    try {
      await writeFile(target, file.buffer, { mode: 0o600, flag: 'wx' });
      await promisify(execFile)(config.scanner.executable, [...config.scanner.args, target], {
        windowsHide: true, timeout: 30000,
      });
    } catch {
      throw new BadRequestException('O verificador corporativo não aprovou o arquivo ou está indisponível.');
    } finally {
      await rm(target, { force: true });
      await rmdir(directory);
    }
  }
  return file;
}

@Controller('ssa/audits')
export class AuditController {
  @Get()
  list(@Req() req: Parameters<typeof towerAccess>[0], @Query() query: unknown) {
    return listAudits(towerAccess(req).branchId, query);
  }

  @Get('export')
  async export(
    @Req() req: Parameters<typeof towerAccess>[0],
    @Query() query: Record<string, string>,
    @Res() res: Response,
  ) {
    const columns = String(query.columns || '').split(',');
    const csv = await exportAudits(towerAccess(req, 'export').branchId, query, columns);
    return res.type('text/csv; charset=utf-8').attachment('auditorias.csv').send(csv);
  }

  @Get('imports')
  imports(@Req() req: Parameters<typeof towerAccess>[0]) {
    return listAuditImports(towerAccess(req).branchId);
  }

  @Post('imports')
  @UseGuards(ImportUploadGuard)
  @UseInterceptors(FileInterceptor('file', {
    limits: { fileSize: limit, files: 1, fields: 1, fieldSize: 100 },
  }))
  async upload(
    @Req() req: Parameters<typeof towerAccess>[0],
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    const actor = towerAccess(req, 'import');
    const workbook = await verifyWorkbook(file);
    return importAudits(actor, workbook.originalname, workbook.buffer);
  }
}
