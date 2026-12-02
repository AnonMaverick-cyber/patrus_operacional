import dotenv from 'dotenv';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
const root = path.resolve(__dirname, '../../..');
if (!process.env.PATRUS_TEST_ROOT) dotenv.config({ path: path.join(root, '.env'), quiet: true });

const numeric = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
const flag = z.enum(['true', 'false']);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const optional = (schema: z.ZodType) => schema.optional();
const schema = z.object({
  APP_ENV: z.enum(['development', 'intranet', 'production', 'e2e']).default('development'),
  APP_PORT: optional(numeric(1, 65535)),
  API_PORT: numeric(1, 65535).default(3001),
  SESSION_HOURS: numeric(1, 168).default(8),
  TEMP_PASSWORD_EXPIRATION_HOURS: numeric(1, 168).default(24),
  MAX_UPLOAD_MB: numeric(1, 512).default(10),
  SSA_IMPORT_MAX_MB: optional(numeric(1, 512)),
  APISUL_TIMEOUT_SECONDS: numeric(15, 900).default(240),
  BACKUP_RETENTION_DAYS: optional(numeric(1, 3650)),
  BACKUP_TIME: optional(clock),
  DAILY_SNAPSHOT_TIME: optional(clock),
  BACKUP_AUTO_ENABLED: optional(flag),
  APISUL_ENABLED: optional(flag),
  APISUL_TI_AUTHORIZED: optional(flag),
  APISUL_FLEET_ENABLED: optional(flag),
  UNLOADING_REALTIME_ENABLED: optional(flag),
  OPERATIONAL_SYNC_ENABLED: optional(flag),
  DAILY_SNAPSHOT_ENABLED: optional(flag),
  OPERATIONAL_PRIORITY_ENABLED: optional(flag),
  APP_TRUST_PROXY: numeric(0, 3).default(0),
  SMTP_PORT: optional(numeric(1, 65535)),
});
const parsed = schema.safeParse(
  Object.fromEntries(Object.entries(process.env).filter(([, value]) => value !== '')),
);
if (!parsed.success) {
  throw new Error(
    'Variáveis inválidas: ' + parsed.error.issues.map((issue) => issue.path.join('.')).join(', '),
  );
}
const env = parsed.data;
const secret = process.env.SESSION_SECRET || '';
if (secret.length < 32 || secret.startsWith('SUBSTITUA_'))
  throw new Error('Configure SESSION_SECRET com pelo menos 32 caracteres aleatórios.');
const database = URL.canParse(process.env.DATABASE_URL || '')
  ? new URL(process.env.DATABASE_URL!)
  : null;
if (
  !database ||
  !['postgresql:', 'postgres:'].includes(database.protocol) ||
  database.pathname === '/'
) {
  throw new Error('DATABASE_URL precisa indicar um banco PostgreSQL.');
}
const webUrl = process.env.APP_URL?.trim() || 'http://localhost:3000';
const publicUrl = URL.canParse(webUrl) ? new URL(webUrl) : null;
if (
  !publicUrl ||
  !['https:', 'http:'].includes(publicUrl.protocol) ||
  publicUrl.pathname !== '/' ||
  publicUrl.username ||
  publicUrl.password ||
  publicUrl.search ||
  publicUrl.hash
) {
  throw new Error('APP_URL precisa indicar a origem HTTP ou HTTPS do portal.');
}
const tlsCert = process.env.TLS_CERT_PATH;
const tlsKey = process.env.TLS_KEY_PATH;
if (
  Boolean(tlsCert) !== Boolean(tlsKey) ||
  [tlsCert, tlsKey].some((file) => file && !fs.existsSync(path.resolve(root, file)))
) {
  throw new Error('Informe TLS_CERT_PATH e TLS_KEY_PATH juntos e verifique os arquivos.');
}
if (tlsCert && publicUrl.protocol !== 'https:') throw new Error('TLS exige APP_URL HTTPS.');
if (
  (env.APP_ENV === 'production' && publicUrl.protocol !== 'https:') ||
  (publicUrl.protocol === 'https:' && !tlsCert && !env.APP_TRUST_PROXY)
) {
  throw new Error('Produção exige APP_URL HTTPS e TLS nativo ou proxy explicitamente configurado.');
}
if (
  (process.env.SMTP_USER && !process.env.SMTP_HOST) ||
  Boolean(process.env.SMTP_HOST) !== Boolean(process.env.SMTP_FROM) ||
  Boolean(process.env.SMTP_USER) !== Boolean(process.env.SMTP_PASSWORD)
) {
  throw new Error('Configure SMTP_HOST e SMTP_FROM juntos e confira SMTP_USER e SMTP_PASSWORD.');
}
const backupKey = process.env.BACKUP_ENCRYPTION_KEY;
if (backupKey && Buffer.from(backupKey, 'base64').length !== 32) {
  throw new Error('BACKUP_ENCRYPTION_KEY precisa representar 32 bytes em base64.');
}
function scannerConfig() {
  if (!process.env.FILE_SCANNER_PATH) return;
  const executable = path.resolve(root, process.env.FILE_SCANNER_PATH);
  if (!fs.existsSync(executable)) throw new Error('Verifique o executável em FILE_SCANNER_PATH.');
  try {
    const args = z.array(z.string()).parse(JSON.parse(process.env.FILE_SCANNER_ARGS || '[]'));
    return { executable, args };
  } catch {
    throw new Error('FILE_SCANNER_ARGS precisa ser uma lista JSON de textos.');
  }
}

export const config = {
  root,
  production: env.APP_ENV === 'production',
  development: env.APP_ENV === 'development',
  secureCookie: publicUrl.protocol === 'https:',
  trustProxy: env.APP_TRUST_PROXY,
  port: env.API_PORT,
  url: publicUrl.origin,
  storage: path.resolve(root, process.env.STORAGE_PATH || 'storage'),
  scanner: scannerConfig(),
  secret,
  sessionHours: env.SESSION_HOURS,
  temporaryHours: env.TEMP_PASSWORD_EXPIRATION_HOURS,
  maxUpload: env.MAX_UPLOAD_MB * 1024 * 1024,
  apisulTimeoutMs: env.APISUL_TIMEOUT_SECONDS * 1000,
};
