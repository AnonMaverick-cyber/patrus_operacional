import { towerJobs } from './ssa/scheduler';
import {
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  Controller,
  Get,
  Post,
  Req,
  Body,
  ForbiddenException,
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
const jobLifetime = 2 * 60 * 60 * 1000;
const retryInterval = 10 * 60 * 1000;
const maxDailyAttempts = 3;

export async function runBackup(
  kind: 'BACKUP' | 'RESTORE_TEST',
  actor?: Actor,
  filename?: string,
  scheduledDay?: string,
) {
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
    const now = new Date();
    const jobs = { kind: { in: ['BACKUP', 'RESTORE_TEST'] }, status: 'RUNNING' };
    await tx.jobRun.updateMany({
      where: { ...jobs, startedAt: { lte: new Date(+now - jobLifetime) } },
      data: {
        status: 'FAILED',
        message: 'Execução interrompida ou prazo excedido.',
        finishedAt: now,
      },
    });
    if (await tx.jobRun.findFirst({ where: jobs })) {
      if (scheduledDay) return null;
      ensure(false, 'Há outra operação de backup ou verificação em andamento.');
    }
    if (scheduledDay) {
      const attempts = await tx.jobRun.findMany({
        where: { scheduledDay },
        orderBy: { startedAt: 'desc' },
        take: maxDailyAttempts,
      });
      if (
        attempts.some((row) => row.status === 'SUCCESS') ||
        attempts.length >= maxDailyAttempts ||
        (attempts[0] && +now - +(attempts[0].finishedAt || attempts[0].startedAt) < retryInterval)
      )
        return null;
    }
    const created = await tx.jobRun.create({
      data: {
        kind,
        scheduledDay,
        status: 'RUNNING',
        message:
          kind === 'BACKUP'
            ? 'Gerando cópia criptografada.'
            : 'Restaurando em banco temporário para verificação.',
        filename,
      },
    });
    if (actor) await audit(tx, actor, kind, 'settings', created.id, { kind });
    return created;
  });
  if (!job) return null;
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
      timeout: jobLifetime - 60000,
      windowsHide: true,
    },
  );
  let output = '';
  child.stdout.on('data', (c) => {
    output = (output + c.toString()).slice(-12000);
  });
  child.stderr.on('data', () => {});
  let launchFailed = false;
  child.once('error', () => {
    launchFailed = true;
  });
  child.once('close', async (code) => {
    const result = kind === 'BACKUP' ? output.match(/patrus-[\dTZ-]+\.pbackup/)?.[0] : filename;
    const artifact = result && path.join(dir, result);
    const proof = kind === 'RESTORE_TEST' && artifact ? artifact + '.verified.json' : artifact;
    const exists =
      proof &&
      (await fs.promises
        .stat(proof)
        .then((info) => info.isFile())
        .catch(() => false));
    const success = code === 0 && Boolean(exists);
    const message = success
      ? kind === 'BACKUP'
        ? 'Backup criptografado concluído. Execute o teste de restauração.'
        : 'Restauração testada: banco, saldos e anexos conferidos.'
      : launchFailed
        ? 'Não foi possível executar o utilitário. Verifique permissões e binários.'
        : 'A cópia ou a comprovação da restauração falhou. Confira destino, configuração e utilitários.';
    try {
      await db.jobRun.updateMany({
        where: { id: job.id, status: 'RUNNING' },
        data: {
          status: success ? 'SUCCESS' : 'FAILED',
          message,
          finishedAt: new Date(),
          filename: success ? result : filename,
        },
      });
    } catch {
      console.error(JSON.stringify({ event: 'backup_result_persistence_failed', jobId: job.id }));
    }
  });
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
    try {
      await syncTracking();
    } catch {
      console.error(
        JSON.stringify({ event: 'tracking_job_failed', time: new Date().toISOString() }),
      );
    } finally {
      this.trackingBusy = false;
    }
  }
  async tick() {
    if (this.busy || process.env.VITEST) return;
    this.busy = true;
    try {
      await towerJobs().catch(() =>
        console.error('Falha ao atualizar o histórico e os avisos operacionais SSA.'),
      );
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
        if (time >= settings.time) await runBackup('BACKUP', undefined, undefined, current);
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

  @Post('reset') async reset(@Req() r: any, @Body() input: unknown) {
    authorize(r.actor, 'settings', 'edit');
    if (r.actor.role !== 'SUPERADMIN') throw new ForbiddenException();
    parse(z.object({ confirmation: z.literal('LIMPAR TODAS AS BASES') }), input);
    await transaction(async (tx) => {
      await tx.$executeRaw`TRUNCATE TABLE
        apisul_current_tracking,
        apisul_tracking_history,
        attachments,
        collection_history,
        collection_requests,
        data_import_batches,
        data_import_errors,
        data_import_staging,
        drivers,
        idempotency_keys,
        import_batches,
        import_changes,
        import_records,
        logistics_document_identities,
        logistics_document_invoices,
        logistics_document_observations,
        logistics_documents,
        notifications,
        obligation_adjustments,
        operational_sequences,
        pallet_compensations,
        pallet_dispatch_items,
        pallet_dispatches,
        pallet_jack_maintenance,
        pallet_jack_movements,
        pallet_jacks,
        pallet_obligation_movements,
        pallet_obligations,
        pallet_return_allocations,
        pallet_returns,
        pallet_stock_locations,
        pallet_transfer_items,
        pallet_transfers,
        pallet_trip_accountings,
        pallet_trip_issues,
        pallet_types,
        ssa_alert_states,
        ssa_appointment_documents,
        ssa_appointments,
        ssa_attachments,
        ssa_content,
        ssa_customer_procedures,
        ssa_daily_snapshots,
        ssa_discrepancies,
        ssa_dock_reservations,
        ssa_docks,
        ssa_events,
        ssa_manifest,
        ssa_occurrence_source_rows,
        ssa_occurrence_sources,
        ssa_pallet_links,
        ssa_priority_overrides,
        ssa_snapshot_members,
        ssa_tracking_current_detail,
        ssa_tracking_events,
        ssa_tracking_matches,
        ssa_treatments,
        ssa_unload_baseline_documents,
        ssa_unload_baselines,
        ssa_unload_progress,
        ssa_unloading,
        ssa_volume_records,
        ssa_yard_queue,
        stock_actions,
        stock_adjustments,
        stock_movements,
        transfer_discrepancies,
        transfer_receipts,
        vehicles`;
      await tx.setting.deleteMany({ where: { OR:
        ['migration:', 'ssa-summary:', 'notify:', 'ssa-last-reconcile:', 'ssa-last-alert-check:']
          .map(prefix => ({ key: { startsWith: prefix } }))
      } });
      await audit(tx, r.actor, 'DATABASE_RESET', 'settings', 'operational');
    });
    return { success: true };
  }

  @Get('backup') async status(@Req() r: any) {
    admin(r.actor);
    const orderBy = { startedAt: 'desc' } as const;
    const [settings, jobs, lastBackup, lastVerification] = await Promise.all([
      backupSettings(),
      db.jobRun.findMany({
        where: { kind: { in: ['BACKUP', 'RESTORE_TEST'] } },
        orderBy,
        take: 30,
      }),
      db.jobRun.findFirst({ where: { kind: 'BACKUP', status: 'SUCCESS' }, orderBy }),
      db.jobRun.findFirst({ where: { kind: 'RESTORE_TEST', status: 'SUCCESS' }, orderBy }),
    ]);
    return {
      settings,
      jobs,
      lastBackup,
      lastVerification,
      backupAgeHours: lastBackup?.finishedAt
        ? Math.floor((Date.now() - +lastBackup.finishedAt) / 3600000)
        : null,
      connection: { https: Boolean(r.secure), secureCookie: config.secureCookie },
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
