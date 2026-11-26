import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import os from 'node:os';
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
const children = [];
function launch(args, env = process.env, stdio = 'inherit') {
  const child = spawn(process.execPath, args, { cwd: root, env, stdio, windowsHide: true });
  children.push(child);
  return child;
}
async function finish(child) {
  const status = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });
  if (status !== 0) throw new Error(`Comando encerrou com código ${status}.`);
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
async function stop() {
  for (const child of children.toReversed())
    if (child.exitCode === null) {
      if (child.connected) {
        child.send('stop');
        await Promise.race([new Promise((r) => child.once('exit', r)), delay(5000)]);
      }
      if (child.exitCode === null) child.kill('SIGTERM');
    }
}
function networkConfig() {
  const port = Number(process.env.APP_PORT || 3000);
  const host = process.env.APP_HOST || '0.0.0.0';
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('APP_PORT deve ser uma porta válida.');
  const tls = Boolean(process.env.TLS_CERT_PATH && process.env.TLS_KEY_PATH);
  const protocol = tls ? 'https' : 'http';
  const listenOnAll = ['0.0.0.0', '::'].includes(host);
  const privateAddress = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
  const virtualInterface = /virtual|vethernet|hyper-v|wsl|loopback|docker|vmware|vbox|tunnel/i;
  const adapters = Object.entries(os.networkInterfaces());
  const lanAdapters = adapters.filter(([name]) => !virtualInterface.test(name));
  const lanIPs = listenOnAll
    ? [...new Set(lanAdapters.flatMap(([, addresses]) => (addresses || [])
        .filter(({ address, family, internal }) => family === 'IPv4' && !internal && privateAddress.test(address))
        .map(({ address }) => address)))]
    : [];
  const origin = (name) => `${protocol}://${name.includes(':') && !name.startsWith('[') ? '[' + name + ']' : name}:${port}`;
  const networkOrigins = lanIPs.map(origin);
  const configuredUrl = process.env.APP_URL?.trim();
  if (process.env.APP_ENV === 'production' && !configuredUrl?.startsWith('https://'))
    throw new Error('Produção exige APP_URL com o endereço HTTPS definitivo.');
  const url = configuredUrl || networkOrigins[0] || origin(listenOnAll ? 'localhost' : host);
  const allowedOrigins = [url, origin('localhost'), origin('127.0.0.1'), ...networkOrigins];
  return { port, host, url, allowedOrigins, networkOrigins };
}
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, async () => {
    await stop();
    process.exit(0);
  });
try {
  const { port, host, url, allowedOrigins, networkOrigins } = networkConfig();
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
    const database = launch(['scripts/local-db.mjs'], process.env, [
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
  await client.end();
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
  const server = launch(['apps/api/dist/main.js'], env);
  console.log(
    `\nPatrus Portal Operacional\nEndereço: ${url}\nEscuta: ${host}:${port}\n${networkOrigins.length ? 'Acesso interno: ' + networkOrigins.join(' ou ') + '\n' : ''}Banco de dados local permanece privado.\nCtrl+C para encerrar.\n`,
  );
  await finish(server);
} catch (error) {
  console.error(`Não foi possível iniciar o portal: ${error.message}`);
  process.exitCode = 1;
} finally {
  await stop();
}
