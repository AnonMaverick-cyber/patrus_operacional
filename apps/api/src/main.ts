import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Module, Catch, ExceptionFilter, ArgumentsHost, HttpException } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { AuthGuard } from './access';
import { AuthController, AccountController, rateLimit } from './auth';
import { PortalController } from './controller';
import { config } from './config';
import { db } from './db';
import { initialize } from './admin';
import { PersonalController } from './account';
import { TrackingController } from './tracking';
import { ExtensionController } from './extension-controller';
import { BackgroundJobs, SystemController } from './jobs';
import { TowerController } from './ssa/controller';
import { AuditController } from './ssa/audit-controller';
import { SsaImportController } from './ssa/import-controller';
import { SsaOperationsController } from './ssa/operations-controller';
import { SchedulingClientsController } from './ssa/scheduling-clients-controller';
import { SchedulingWorkController } from './ssa/scheduling-work-controller';
import { SchedulingQueueController } from './ssa/scheduling-queue-controller';
import { SchedulingImportsController } from './ssa/scheduling-imports-controller';
import { SchedulingRulesController } from './ssa/scheduling-rules-controller';
import { SchedulingAutomationController } from './ssa/scheduling-automation-controller';
import { SchedulingBulkController } from './ssa/scheduling-bulk-controller';
import { SchedulingFiltersController } from './ssa/scheduling-filters-controller';
import { SchedulingQualityController } from './ssa/scheduling-quality-controller';
import { SchedulingStatusController } from './ssa/scheduling-status-controller';
import { SchedulingAuditController } from './ssa/scheduling-audit';
import { SchedulingReportsController } from './ssa/scheduling-reports';
import { WorkspacesController } from './ssa/workspaces-controller';
import { NotificationsCenterController } from './notifications-controller';
import {EvidenceController} from './ssa/attachments';
@Catch()
class Errors implements ExceptionFilter {
  catch(error: any, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    const status =
      error instanceof HttpException
        ? error.getStatus()
        : error.code === 'P2025'
          ? 404
          : error.code === 'P2002'
            ? 409
            : 500;
    const message =
      error instanceof HttpException
        ? error.message
        : error.code === 'P2025'
          ? 'Registro não encontrado.'
          : error.code === 'P2002'
            ? 'Já existe um registro com esta identificação.'
            : 'Não foi possível concluir a operação.';
    if (status === 500)
      console.error(
        JSON.stringify({ level: 'error', event: 'request_failed', code: error.code || error.name,
          databaseCode: error.code === 'P2010' && /^[A-Z0-9]{5}$/.test(String(error.meta?.code)) ? error.meta.code : undefined }),
      );
    const detail = error instanceof HttpException ? error.getResponse() : null;
    res.status(status).json({
      statusCode: status,
      message:
        detail && typeof detail === 'object' && 'message' in detail
          ? (detail as any).message
          : message,
      ...(detail && typeof detail === 'object' && 'mfaRequired' in detail
        ? { mfaRequired: true }
        : {}),
    });
  }
}
@Module({
  controllers: [
    AuthController,
    AccountController,
    PersonalController,
    PortalController,
    ExtensionController,
    TrackingController,
    TowerController,
    AuditController,
    SsaImportController,
    SsaOperationsController,
    SchedulingClientsController,
    SchedulingWorkController,
    SchedulingQueueController,
    SchedulingImportsController,
    SchedulingRulesController,
    SchedulingAutomationController,
    SchedulingBulkController,
    SchedulingFiltersController,
    SchedulingQualityController,
    SchedulingStatusController,
    SchedulingAuditController,
    SchedulingReportsController,
    WorkspacesController,
    NotificationsCenterController,
    EvidenceController,
    SystemController,
  ],
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }, BackgroundJobs],
})
export class AppModule {}
const nativeServer = process.argv.includes('--native-server');
export async function createApp() {
  const httpsOptions =
    process.env.TLS_CERT_PATH && process.env.TLS_KEY_PATH
      ? {
          cert: fs.readFileSync(path.resolve(config.root, process.env.TLS_CERT_PATH)),
          key: fs.readFileSync(path.resolve(config.root, process.env.TLS_KEY_PATH)),
        }
      : undefined;
  const app = await NestFactory.create(AppModule, {
    logger: process.env.VITEST
      ? false
      : config.development && !nativeServer
        ? ['error', 'warn', 'log']
        : ['error', 'warn'],
    bodyParser: false,
    httpsOptions,
  });
  app.setGlobalPrefix('api');
  if (config.trustProxy) app.getHttpAdapter().getInstance().set('trust proxy', config.trustProxy);
  const servesHttps = config.secureCookie;
  if (servesHttps) {
    app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (!req.secure) return res.status(403).send('Acesse o portal pelo endereço HTTPS.');
      next();
    });
  }
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          imgSrc: ["'self'", 'data:', 'blob:'],
          // HTTP on a LAN has no HTTPS listener for the browser to upgrade to.
          upgradeInsecureRequests: servesHttps ? [] : null,
        },
      },
      strictTransportSecurity: servesHttps,
    }),
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  const e2eDatabase = process.env.APP_ENV === 'e2e' ? new URL(process.env.DATABASE_URL!) : null;
  const isolatedBrowserSuite = process.env.API_HOST === '127.0.0.1' &&
    e2eDatabase?.hostname === '127.0.0.1' && /^patrus_e2e(?:_\d+)?$/.test(e2eDatabase.searchParams.get('schema') || '');
  const requestsPerMinute = isolatedBrowserSuite ? 3000 : 600;
  app.use('/api', (req: any, res: any, next: any) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const allowed = new Set([config.url, new URL(config.url).origin]);
      for (const origin of (process.env.APP_ALLOWED_ORIGINS || '').split(',').filter(Boolean))
        allowed.add(origin);
      if (config.development && !servesHttps) {
        allowed.add('http://127.0.0.1:3000');
        allowed.add('http://localhost:3000');
      }
      if (req.headers.origin && !allowed.has(req.headers.origin))
        return res.status(403).json({ message: 'Origem de requisição não autorizada.' });
    }
    try {
      rateLimit(`api:${req.ip}`, requestsPerMinute, 60000);
      next();
    } catch {
      return res.status(429).json({ message: 'Limite de requisições atingido.' });
    }
  });
  app.useGlobalFilters(new Errors());
  if (config.development && ['127.0.0.1', 'localhost', '::1'].includes(process.env.API_HOST || '127.0.0.1')) {
    const doc = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('Patrus Portal Operacional SSA')
        .setDescription(
          'API privada. Autentique em /api/auth/login; envie cookie de sessão e x-csrf-token. Operações de estoque exigem Idempotency-Key UUID.',
        )
        .setVersion('1.0')
        .addCookieAuth('patrus_session')
        .build(),
    );
    SwaggerModule.setup('api/docs', app, doc);
  }
  const webRoot = path.resolve(config.root, process.env.WEB_DIST_PATH || 'apps/web/dist');
  if (process.env.SERVE_WEB === 'true' && fs.existsSync(path.join(webRoot, 'index.html'))) {
    const staticFiles = express.static(webRoot, {
      index: false,
      setHeaders: (res, file) => {
        // Vite fingerprints build assets; a new build generates a new URL.
        const relative = path.relative(webRoot, file).split(path.sep).join('/');
        res.setHeader('Cache-Control',
          /^assets\/.+-[A-Za-z0-9_-]{8,}\.[^/]+$/.test(relative)
            ? 'public, max-age=31536000, immutable'
            : 'no-cache');
      },
    });
    app.use((req: any, res: any, next: any) => {
      if (req.path === '/api' || req.path.startsWith('/api/')) return next();
      if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).end();
      // The configured build directory may live under .local during tests.
      // Only this fixed entry file can be served by the SPA fallback.
      staticFiles(req, res, () => res.sendFile(path.join(webRoot, 'index.html'), {
        dotfiles: 'allow',
        headers: { 'Cache-Control': 'no-cache' },
      }));
    });
  }
  app.enableShutdownHooks();
  return app;
}
async function main() {
  await db.$connect();
  await initialize();
  const app = await createApp();
  await app.listen(config.port, process.env.API_HOST || '127.0.0.1');
  if (nativeServer) {
    console.log(`Portal disponível em ${config.url}`);
  } else {
    console.log(`API disponível na porta ${config.port}.`);
  }
}
if (require.main === module)
  main().catch(() => {
    console.error('Falha ao iniciar. Verifique PostgreSQL, .env e migrations.');
    process.exitCode = 1;
  });
