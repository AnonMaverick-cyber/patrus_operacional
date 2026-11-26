import './setup.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import dotenv from 'dotenv';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(root, '.env'), quiet: true });
const url = new URL(process.env.DATABASE_URL);
if (!['127.0.0.1', 'localhost'].includes(url.hostname))
  throw new Error('db:local exige banco em loopback.');
const databaseDir = path.join(root, '.local', 'postgres');
const pg = new EmbeddedPostgres({
  databaseDir,
  user: decodeURIComponent(url.username),
  password: decodeURIComponent(url.password),
  port: Number(url.port),
  persistent: true,
  authMethod: 'scram-sha-256',
  autoRehydrateSymlinks: true,
  postgresFlags: ['-h', '127.0.0.1'],
  onLog: () => {},
  onError: () => {},
});
if (!fs.existsSync(path.join(databaseDir, 'PG_VERSION'))) await pg.initialise();
await pg.start();
const client = pg.getPgClient();
await client.connect();
const name = url.pathname.slice(1);
if (!/^[a-z][a-z0-9_]*$/.test(name)) throw new Error('Nome de banco local inválido.');
const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
await client.end();
if (!existing.rows.length) await pg.createDatabase(name);
console.log(
  `PostgreSQL local em 127.0.0.1:${url.port}, banco ${name}. Ctrl+C para parar. Dados preservados em .local/postgres.`,
);
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, async () => {
    await pg.stop();
    process.exit(0);
  });
process.on('message', async (message) => {
  if (message === 'stop') {
    await pg.stop();
    process.exit(0);
  }
});
setInterval(() => {}, 60000);
