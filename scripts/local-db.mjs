import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';
import dotenv from 'dotenv';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prepared = process.argv.includes('--prepared');
if (!prepared) await import('./setup.mjs');
dotenv.config({ path: path.join(root, '.env'), quiet: true });
const url = new URL(process.env.DATABASE_URL);
if (!['127.0.0.1', 'localhost'].includes(url.hostname))
  throw new Error('db:local exige banco em loopback.');
const databaseDir = path.join(root, '.local', 'postgres');
let startupLog = '';
const pg = new EmbeddedPostgres({
  databaseDir,
  user: decodeURIComponent(url.username),
  password: decodeURIComponent(url.password),
  port: Number(url.port),
  persistent: true,
  authMethod: 'scram-sha-256',
  autoRehydrateSymlinks: true,
  postgresFlags: ['-h', '127.0.0.1'],
  onLog: message => { if (!ready) startupLog = (startupLog + message + '\n').slice(-8192); },
  onError: console.error,
});
let ready = false;
let stopping = false;
let stopRequested = false;
function requestStop() {
  stopRequested = true;
  if (ready) void shutdown();
}
process.on('message', message => { if (message === 'stop') requestStop(); });
process.on('disconnect', requestStop);
if (!fs.existsSync(path.join(databaseDir, 'PG_VERSION'))) await pg.initialise();
try {
  await pg.start();
} catch (error) {
  throw new Error(startupLog.trim() || 'Falha ao iniciar o PostgreSQL local.', { cause: error });
}
const client = pg.getPgClient();
await client.connect();
const name = url.pathname.slice(1);
if (!/^[a-z][a-z0-9_]*$/.test(name)) throw new Error('Nome de banco local inválido.');
const existing = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
await client.end();
if (!existing.rows.length) await pg.createDatabase(name);
if (!prepared) console.log(
  `PostgreSQL local em 127.0.0.1:${url.port}, banco ${name}.${prepared ? '' : ' Ctrl+C para parar.'} Dados preservados em .local/postgres.`,
);
async function shutdown(){
  if(stopping)return;
  stopping=true;
  if(process.platform==='win32'){
    const ctl=path.join(root,'node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe');
    execFileSync(ctl,['-D',databaseDir,'stop','-m','fast','-w','-t','120'],{windowsHide:true,stdio:'inherit'});
  }else await pg.stop();
  process.exit(0);
}
for(const signal of ['SIGINT','SIGTERM'])process.prependListener(signal,()=>void shutdown());
ready = true;
if (stopRequested) await shutdown();
else if (process.connected) process.send('ready');
setInterval(() => {}, 60000);
