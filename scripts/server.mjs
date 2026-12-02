import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import {networkConfig} from './server-network.mjs';
import { createRequire } from 'node:module';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
if (
  !fs.existsSync(path.join(root, 'node_modules')) ||
  !fs.existsSync(path.join(root, 'apps/api/dist/main.js')) ||
  !fs.existsSync(path.join(root, 'apps/web/dist/index.html'))
) {
  console.error('Prepare o projeto uma vez com preparar-servidor.cmd ou npm run prepare:server.');
  process.exit(1);
}
await import('./setup.mjs');
const { default: dotenv } = await import('dotenv');
dotenv.config({ path: path.join(root, '.env'), quiet: true });
const { default: pg } = await import('pg');
const require = createRequire(import.meta.url);
const children = [];
let instanceLock;
function launch(args, env = process.env, stdio = 'inherit') {
  const child = spawn(process.execPath, args, { cwd: root, env, stdio, detached: process.platform==='win32' && Array.isArray(stdio) && stdio.includes('ipc'), windowsHide: true });
  children.push(child);
  return child;
}
async function finish(child) {
  const status = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });
  if (status !== 0 && !stopping) throw new Error(`Comando encerrou com código ${status}.`);
}
async function connect() {
  const url = new URL(process.env.DATABASE_URL);
  const schema = url.searchParams.get('schema') || 'public';
  if (!/^[a-z][a-z0-9_]*$/.test(schema)) throw new Error('Schema inválido.');
  const client = new pg.Client({
    connectionString: url.toString(),
    connectionTimeoutMillis: 1500,
  });
  try {
    await client.connect();
    await client.query(`SET search_path TO "${schema}"`);
  } catch {
    await client.end().catch(() => {});
    return null;
  }
  if (process.env.DATABASE_MODE !== 'external') {
    try {
      const expected = fs.realpathSync(path.join(root, '.local', 'postgres'));
      const { rows: [{ data_directory: actual }] } = await client.query('SHOW data_directory');
      if (path.relative(expected, fs.realpathSync(actual))) throw new Error('Outro diretório PostgreSQL.');
    } catch {
      await client.end().catch(() => {});
      throw new Error('O PostgreSQL conectado não pertence à pasta .local/postgres deste projeto.');
    }
  }
  return client;
}
let stopTask;
function stop(){return stopTask??=stopChildren();}
async function stopChildren() {
  for (const child of children.toReversed())
    if (child.exitCode === null) {
      if (child.connected) {
        const closed=new Promise(resolve=>child.once('exit',resolve));
        child.send('stop');
        await closed;
        continue;
      }
      if (child.exitCode === null) child.kill('SIGTERM');
    }
}
let stopping=false;
async function shutdown(){
  if(stopping)return;
  stopping=true;
  await stop();
  process.exit(0);
}
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,shutdown);
process.on('message',message=>{if(message==='stop')void shutdown();});
try {
  const { port, host, url, allowedOrigins, networkOrigins } = await networkConfig();
  Object.assign(process.env, { API_PORT: String(port), API_HOST: host, APP_URL: url });
  require(path.join(root, 'apps/api/dist/config.js'));
  const dbHost = new URL(process.env.DATABASE_URL).hostname;
  if (process.env.DATABASE_MODE !== 'external' && !['localhost', '127.0.0.1'].includes(dbHost))
    throw new Error('No modo integrado, DATABASE_URL deve apontar para o PostgreSQL local.');
  let client = await connect();
  if (!client) {
    const url = new URL(process.env.DATABASE_URL);
    if (
      process.env.DATABASE_MODE === 'external' ||
      !['localhost', '127.0.0.1'].includes(url.hostname)
    )
      throw new Error(
        'PostgreSQL configurado indisponível. Verifique DATABASE_URL e a conexão de rede.',
      );
    const database = launch(['scripts/local-db.mjs', '--prepared'], process.env, [
      'inherit',
      'inherit',
      'inherit',
      'ipc',
    ]);
    for (let attempts = 0; attempts < 90; attempts++) {
      if (database.exitCode !== null)
        throw new Error(
          'PostgreSQL local não iniciou. Confira a porta e as permissões da pasta .local.',
        );
      client = await connect();
      if (client) break;
      await delay(500);
    }
    if (!client) throw new Error('Tempo esgotado aguardando o banco.');
  }
  instanceLock=client;
  client.on('error',()=>{if(!stopping){console.error('Conexão de controle com o PostgreSQL interrompida.');void shutdown();}});
  const { rows:[instance] }=await client.query("SELECT pg_try_advisory_lock(hashtext('patrus-native-server'),hashtext(current_database())) AS acquired");
  if(!instance.acquired) throw new Error('Já existe um servidor nativo usando este banco.');
  await finish(launch(['scripts/migrate-db.mjs']));
  const database = await connect();
  const users = await database.query('SELECT count(*)::int AS count FROM users');
  await database.end();
  if (users.rows[0].count === 0 || process.argv.includes('--admin'))
    await finish(launch(['apps/api/dist/admin.js']));
  const env = {
    ...process.env,
    API_PORT: String(port),
    API_HOST: host,
    SERVE_WEB: 'true',
    APP_URL: url,
    APP_ALLOWED_ORIGINS: [...new Set(allowedOrigins)].join(','),
  };
  if (networkOrigins.length) console.log('Endereços da rede interna: ' + networkOrigins.join(' ou '));
  const server = launch(['apps/api/dist/main.js', '--native-server'], env);
  await finish(server);
} catch (error) {
  console.error(`Não foi possível iniciar o portal: ${error.message}`);
  process.exitCode = 1;
} finally {
  await instanceLock?.end().catch(()=>{});
  await stop();
}
