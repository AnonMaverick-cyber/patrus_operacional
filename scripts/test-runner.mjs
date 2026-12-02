import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import { verifyTestDatabase } from './test-runtime.mjs';

const [suite, ...args] = process.argv.slice(2);
if (!['api', 'e2e'].includes(suite)) throw new Error('Informe api ou e2e.');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const directory = path.join(root, '.local', 'test-runs');
await mkdir(directory, { recursive: true });
const run = await mkdtemp(path.join(directory, suite + '-'));

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}

const id = randomBytes(8).toString('hex');
const password = randomBytes(24).toString('hex');
const database = 'patrus_test_' + id;
const port = await freePort();
const postgres = new EmbeddedPostgres({
  databaseDir: path.join(run, 'postgres'),
  user: 'patrus_test',
  password,
  port,
  persistent: true,
  authMethod: 'scram-sha-256',
  autoRehydrateSymlinks: true,
  postgresFlags: ['-h', '127.0.0.1'],
  onLog: () => {},
  onError: () => {},
});
const url = 'postgresql://patrus_test:' + password + '@127.0.0.1:' + port + '/' + database;
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (
    /^(PG|DATABASE_|APP_|API_|APISUL_|BACKUP_|FILE_SCANNER_|SMTP_|TLS_|SESSION_|DEFAULT_BRANCH_|ALLOWED_EMAIL_|OPERATIONAL_|DAILY_SNAPSHOT_|WAREHOUSE_|DOTENV_|NODE_OPTIONS$)/i.test(
      key,
    )
  )
    delete env[key];
}
Object.assign(env, {
  PATRUS_TEST_ROOT: run,
  PATRUS_TEST_DATABASE_URL: url,
  DATABASE_URL: url,
  APP_ENV: 'development',
  DATABASE_MODE: 'external',
  APISUL_ENABLED: 'false',
  SESSION_SECRET: randomBytes(32).toString('hex'),
  BACKUP_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  STORAGE_PATH: path.join(run, 'storage'),
  BACKUP_DIRECTORY: path.join(run, 'backups'),
  E2E_PORT: String(suite === 'e2e' ? await freePort() : 3100),
  UI_AUDIT_RUN: env.UI_AUDIT_RUN || 'test-' + id,
});

let child;
let started = false;
let interrupted = false;
function stop() {
  interrupted = true;
  child?.kill();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
try {
  await postgres.initialise();
  await postgres.start();
  started = true;
  await postgres.createDatabase(database);
  await verifyTestDatabase(env);
  if (!interrupted) {
    const entry = suite === 'api' ? 'vitest/vitest.mjs' : '@playwright/test/cli.js';
    child = spawn(
      process.execPath,
      [
        path.join(root, 'node_modules', entry),
        ...(suite === 'api' ? ['run', '--maxWorkers=1'] : ['test']),
        ...args,
      ],
      {
        cwd: suite === 'api' ? path.join(root, 'apps/api') : root,
        env,
        stdio: 'inherit',
        windowsHide: true,
      },
    );
    process.exitCode = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code) => resolve(code ?? (interrupted ? 130 : 1)));
    });
  } else process.exitCode = 130;
} finally {
  process.off('SIGINT', stop);
  process.off('SIGTERM', stop);
  if (started) await postgres.stop();
  if (path.dirname(run) === directory) {
    await rm(run, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
