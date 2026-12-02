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
  `PostgreSQL local em 127.0.0.1:${url.port}, banco ${name}.${prepared ? '' : ' Ctrl+C para parar.'} Dados preservados em .local/postgres.`,
);
let stopping=false;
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
process.on('message',message=>{if(message==='stop')void shutdown();});
process.on('disconnect',()=>void shutdown());
setInterval(() => {}, 60000);
