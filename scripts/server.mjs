import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import {networkConfig} from './server-network.mjs';
import { createRequire } from 'node:module';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
if (
  !fs.existsSync(path.join(root, 'node_modules')) ||
  !fs.existsSync(path.join(root, 'apps/api/dist/main.js')) ||
  !fs.existsSync(path.join(root, 'apps/web/dist/index.html'))
) {
  console.error('Prepare o portal com npm ci e npm run prepare:server, ou execute main.py.');
  process.exit(1);
}
if (!process.argv.includes('--prepared')) await import('./setup.mjs');
const { default: dotenv } = await import('dotenv');
dotenv.config({ path: path.join(root, '.env'), quiet: true });
const { default: pg } = await import('pg');
const require = createRequire(import.meta.url);
const children = [];
let instanceLock;
async function startTunnel(host, port) {
  const bundled = path.join(root, 'runtime', 'cloudflared.exe');
  const installed = path.join(process.env['ProgramFiles(x86)'] || '', 'cloudflared', 'cloudflared.exe');
  const executable = [bundled, installed].find(file => fs.existsSync(file)) || 'cloudflared';
  const address = host === '0.0.0.0' ? '127.0.0.1' : host === '::' ? '::1' : host;
  const protocol = process.env.TLS_CERT_PATH ? 'https' : 'http';
  const target = `${protocol}://${address.includes(':') ? '[' + address + ']' : address}:${port}`;
  const child = spawn(executable, ['tunnel', '--url', target], {
    windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'],
  });
  children.push(child);
  const lines = createInterface({ input: child.stderr });
  const errors = [];
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Cloudflare não forneceu o endereço em 60 segundos.')), 60000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => {
      clearTimeout(timer);
      if (!stopping) console.error('Túnel Cloudflare encerrado (código ' + code + ').');
      reject(new Error(`Falha ao abrir o túnel Cloudflare.${errors.length ? ` ${errors.join(' | ')}` : ''}`));
    });
    lines.on('line', line => {
      errors.push(line);
      if (errors.length > 8) errors.shift();
      const match = line.match(/(?:^|\s)(https:\/\/[a-z0-9-]+\.trycloudflare\.com)(?=\s|$)/);
      if (match) { clearTimeout(timer); resolve(match[1]); }
      else if (/\bERR\b/.test(line)) console.error(line);
    });
  });
}
function launch(args, env = process.env, stdio = 'inherit') {
  // The database worker must pass the launcher's existing console down to
  // initdb and postgres. Detaching it makes Windows allocate a visible one.
  const databaseWorker = Array.isArray(stdio) && stdio.includes('ipc');
  const child = spawn(process.execPath, args, { cwd: root, env, stdio, windowsHide: !databaseWorker });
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
  process.exitCode = 0;
}
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,shutdown);
process.on('message',message=>{if(message==='stop')void shutdown();});
const launcherPid = Number(process.env.PATRUS_LAUNCHER_PID);
if (launcherPid > 0) setInterval(() => {
  try { process.kill(launcherPid, 0); }
  catch (error) { if (error.code === 'ESRCH') void shutdown(); }
}, 1000).unref();
async function start() {
  const configured = await networkConfig(false);
  const { port, host, url, allowedOrigins } = await networkConfig();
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
    const progress = setTimeout(() => console.log('O banco local ainda está iniciando…'), 30000);
    try {
      await new Promise((resolve, reject) => {
        const failed = code => reject(new Error(`O PostgreSQL local encerrou durante a inicialização (código ${code}).`));
        database.once('exit', failed);
        database.once('error', reject);
        database.once('message', message => {
          database.off('exit', failed);
          database.off('error', reject);
          if (message === 'ready') resolve();
          else reject(new Error('Resposta inesperada do inicializador do banco.'));
        });
      });
    } finally {
      clearTimeout(progress);
    }
    client = await connect();
    if (!client) throw new Error('O PostgreSQL iniciou, mas a conexão com o banco configurado falhou.');
  }
  instanceLock=client;
  client.on('error',()=>{if(!stopping){console.error('Conexão de controle com o PostgreSQL interrompida.');void shutdown();}});
  const { rows:[instance] }=await client.query("SELECT pg_try_advisory_lock(hashtext('patrus-native-server'),hashtext(current_database())) AS acquired");
  if(!instance.acquired) {
    if (process.env.CLOUDFLARE_QUICK_TUNNEL === 'true') {
      console.log('O banco já está em uso por outra instância do portal. Consulte o endereço HTTPS no console dessa instância.');
      return;
    }
    for (let candidate = configured.port; candidate <= port; candidate++) {
      const address = new URL(configured.url);
      if (candidate !== configured.port) address.port = String(candidate);
      const health = await fetch(new URL('/api/health', address), {signal: AbortSignal.timeout(1500)})
        .then(response => response.ok ? response.json() : null).catch(() => null);
      if (health?.status === 'ok' && health.database === 'connected') {
        console.log('Portal já está em execução: ' + address.origin);
        return;
      }
    }
    throw new Error('Já existe um servidor usando este banco. A API ainda não respondeu à verificação de saúde.');
  }
  await finish(launch(['scripts/migrate-db.mjs', '--startup']));
  const users = await client.query('SELECT EXISTS (SELECT 1 FROM users) AS populated');
  if (!users.rows[0].populated || process.argv.includes('--admin'))
    await finish(launch(['apps/api/dist/admin.js']));
  const tunnel = process.env.CLOUDFLARE_QUICK_TUNNEL === 'true';
  const publicOrigin = tunnel ? await startTunnel(host, port) : url;
  const env = {
    ...process.env,
    API_PORT: String(port),
    API_HOST: host,
    SERVE_WEB: 'true',
    APP_URL: publicOrigin,
    ...(tunnel && !process.env.TLS_CERT_PATH ? {APP_TRUST_PROXY: '1'} : {}),
    APP_ALLOWED_ORIGINS: (tunnel ? [publicOrigin] : [...new Set(allowedOrigins)]).join(','),
  };
  const server = launch(['apps/api/dist/main.js', '--native-server'], env);
  await finish(server);
}
try {
  await start();
} catch (error) {
  console.error(`Não foi possível iniciar o portal: ${error.message}`);
  process.exitCode = 1;
} finally {
  await instanceLock?.end().catch(()=>{});
  await stop();
}
