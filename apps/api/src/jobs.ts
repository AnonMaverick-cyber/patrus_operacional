import {towerJobs} from './ssa/scheduler';
import {
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  Controller,
  Get,
  Post,
  Req,
  Body,
  ServiceUnavailableException,
} from '@nestjs/common';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { db, transaction } from './db';
import { Actor, authorize } from './access';
import { ensure, parse } from './validation';
import { audit } from './ledger';
import { config } from './config';
import { syncTracking } from './tracking';
import { syncNotifications } from './notifications';
import { networkTime } from './network-time';
const backupSchema = z.object({
  enabled: z.boolean().default(false),
  time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .default('22:00'),
  retentionDays: z.number().int().min(1).max(3650).default(30),
  directory: z.string().trim().min(1).max(500),
});
const backupDefaults = () => ({
  enabled: process.env.BACKUP_AUTO_ENABLED === 'true',
  time: process.env.BACKUP_TIME || '22:00',
  retentionDays: Number(process.env.BACKUP_RETENTION_DAYS || 30),
  directory: process.env.BACKUP_DIRECTORY || '.local/backups',
});
function admin(actor: Actor) {
  authorize(actor, 'settings', 'edit');
  ensure(actor.role === 'SUPERADMIN', 'Backup completo exige superadministrador.');
}
export async function backupSettings() {
  return {
    ...backupDefaults(),
    ...(((await db.setting.findUnique({ where: { key: 'backup' } }))?.value as any) || {}),
  };
}
export async function runBackup(kind: 'BACKUP' | 'RESTORE_TEST', actor?: Actor, filename?: string) {
  if (actor) admin(actor);
  const settings = await backupSettings(),
    dir = path.resolve(config.root, settings.directory);
  ensure(!/^https?:/i.test(settings.directory), 'Use um diretório de armazenamento autorizado.');
  let file: string | undefined;
  if (kind === 'RESTORE_TEST') {
    ensure(
      filename && /^patrus-[\dTZ-]+\.pbackup$/.test(filename),
      'Selecione um backup do portal.',
    );
    file = path.resolve(dir, filename);
    ensure(
      file.startsWith(dir + path.sep) && fs.existsSync(file),
      'Arquivo não encontrado no diretório de backup.',
    );
  }
  const job = await transaction(async (tx) => {
    ensure(
      !(await tx.jobRun.findFirst({
        where: {
          kind: { in: ['BACKUP', 'RESTORE_TEST'] },
          status: 'RUNNING',
          startedAt: { gt: new Date(Date.now() - 3600000) },
        },
      })),
      'Há outra operação de backup ou verificação em andamento.',
    );
    return tx.jobRun.create({
      data: {
        kind,
        status: 'RUNNING',
        message:
          kind === 'BACKUP'
            ? 'Gerando cópia criptografada.'
            : 'Restaurando em banco temporário para verificação.',
        filename,
      },
    });
  });
  const child = spawn(
    process.execPath,
    [
      path.join(config.root, 'scripts', kind === 'BACKUP' ? 'backup.mjs' : 'verify-backup.mjs'),
      ...(file ? [file] : []),
    ],
    {
      cwd: config.root,
      env: {
        ...process.env,
        BACKUP_DIRECTORY: dir,
        BACKUP_RETENTION_DAYS: String(settings.retentionDays),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  );
  let output = '';
  child.stdout.on('data', (c) => {
    output = (output + c.toString()).slice(-12000);
  });
  child.stderr.on('data', () => {});
  const finish = async (status: string, message: string) => {
    const matched = output.match(/patrus-[\dTZ-]+\.pbackup/);
    await db.jobRun
      .update({
        where: { id: job.id },
        data: { status, message, finishedAt: new Date(), filename: matched?.[0] || filename },
      })
      .catch(() => {});
  };
  child.on(
    'error',
    () =>
      void finish(
        'FAILED',
        'Não foi possível executar o utilitário. Verifique permissões, configuração e binários do servidor.',
      ),
  );
  child.on(
    'exit',
    (code) =>
      void finish(
        code === 0 ? 'SUCCESS' : 'FAILED',
        code === 0
          ? kind === 'BACKUP'
            ? 'Backup criptografado concluído. Execute o teste de restauração.'
            : 'Restauração testada: banco, saldos e anexos conferidos.'
          : 'A operação falhou. Verifique a configuração do banco, a chave de criptografia e os utilitários de backup.',
      ),
  );
  if (actor) await audit(db as any, actor, kind, 'settings', job.id, { kind });
  return job;
}
@Injectable()
export class BackgroundJobs implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private trackingTimer?: ReturnType<typeof setInterval>;
  private trackingBusy = false;
  private busy = false;
  async trackingTick() {
    if (this.trackingBusy || process.env.VITEST) return;
    this.trackingBusy = true;
    try { await syncTracking(); }
    catch { console.error(JSON.stringify({event:'tracking_job_failed',time:new Date().toISOString()})); }
    finally { this.trackingBusy = false; }
  }
  async tick() {
    if (this.busy || process.env.VITEST) return;
    this.busy = true;
    try {
      await towerJobs().catch(()=>console.error('Falha ao atualizar o histórico e os avisos operacionais SSA.'));
      await syncNotifications();
      await db.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
      await db.passwordReset.deleteMany({ where: { expiresAt: { lt: new Date() } } });
      const settings = await backupSettings();
      if (settings.enabled) {
        const current = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'America/Bahia',
            dateStyle: 'short',
          }).format(new Date()),
          time = new Intl.DateTimeFormat('en-GB', {
            timeZone: 'America/Bahia',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          }).format(new Date());
        const marker = await db.setting.findUnique({ where: { key: 'backup:lastScheduledDay' } });
        if (time >= settings.time && marker?.value !== current) {
          await runBackup('BACKUP');
          await db.setting.upsert({
            where: { key: 'backup:lastScheduledDay' },
            create: { key: 'backup:lastScheduledDay', value: current },
            update: { value: current },
          });
        }
      }
    } catch {
      console.error(
        JSON.stringify({ event: 'background_job_failed', time: new Date().toISOString() }),
      );
    } finally {
      this.busy = false;
    }
  }
  onModuleInit() {
    if (!process.env.VITEST) {
      this.timer = setInterval(() => void this.tick(), 60000);
      this.timer.unref();
      this.trackingTimer = setInterval(() => void this.trackingTick(), 60000);
      this.trackingTimer.unref();
      void this.trackingTick();
      void this.tick();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    if (this.trackingTimer) clearInterval(this.trackingTimer);
  }
}
@Controller('system')
export class SystemController {
  @Get('time') async time() {
    const time = await networkTime();
    if (!time) throw new ServiceUnavailableException('Horário de rede indisponível.');
    return time;
  }

  @Get('backup') async status(@Req() r: any) {
    admin(r.actor);
    const settings = await backupSettings();
    return {
      settings,
      jobs: await db.jobRun.findMany({
        where: { kind: { in: ['BACKUP', 'RESTORE_TEST'] } },
        orderBy: { startedAt: 'desc' },
        take: 30,
      }),
    };
  }
  @Post('backup/settings') async configure(@Req() r: any, @Body() input: any) {
    admin(r.actor);
    const data = parse(backupSchema, input);
    ensure(!/^\w+:\/\//.test(data.directory), 'Configure um diretório de arquivos, sem URL.');
    await transaction(async (tx) => {
      await tx.setting.upsert({
        where: { key: 'backup' },
        create: { key: 'backup', value: data },
        update: { value: data },
      });
      await audit(tx, r.actor, 'BACKUP_CONFIGURE', 'settings', 'backup', { ...data });
    });
    return data;
  }
  @Post('backup/run') run(@Req() r: any) {
    return runBackup('BACKUP', r.actor);
  }
  @Post('backup/verify') verify(@Req() r: any, @Body() input: any) {
    return runBackup('RESTORE_TEST', r.actor, input.filename);
  }
}
