import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import dotenv from 'dotenv';
import pg from 'pg';
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (!process.env.PATRUS_TEST_ROOT) dotenv.config({ path: path.join(root, '.env'), quiet: true });
export const source = new URL(process.env.DATABASE_URL);
export const schema = source.searchParams.get('schema') || 'public';
if (!/^[a-z][a-z0-9_]*$/.test(schema)) throw new Error('Schema de backup inválido.');
export const key = Buffer.from(process.env.BACKUP_ENCRYPTION_KEY || '', 'base64');
if (key.length !== 32)
  throw new Error(
    'Configure BACKUP_ENCRYPTION_KEY em base64 (32 bytes), preservada em cofre separado.',
  );
export const connection = {
  host: source.hostname,
  port: Number(source.port) || 5432,
  user: decodeURIComponent(source.username),
  password: decodeURIComponent(source.password),
  database: source.pathname.slice(1),
};
export const environment = {
  ...process.env,
  PGHOST: connection.host,
  PGPORT: String(connection.port),
  PGUSER: connection.user,
  PGPASSWORD: connection.password,
  PGDATABASE: connection.database,
};
export const storedFileName = /^(?:(?:ssa-evidence\/)?[a-f0-9-]+|ssa-imports\/[a-f0-9-]{36}|apisul\/snapshot\.sqlite)$/;
export function executable(name) {
  if (process.env.PG_BIN)
    return path.join(process.env.PG_BIN, name + (process.platform === 'win32' ? '.exe' : ''));
  const local = path.join(
    root,
    'node_modules/@embedded-postgres/windows-x64/native/bin',
    name + '.exe',
  );
  return process.platform === 'win32' && fs.existsSync(local) ? local : name;
}
export async function run(name, args, env = environment) {
  await new Promise((resolve, reject) => {
    const child = spawn(executable(name), args, {
      env,
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    let error = '';
    child.stderr.on('data', (c) => {
      error += c.toString();
    });
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0
        ? resolve()
        : reject(
            new Error(
              `${name} falhou (${code}). ${error.replaceAll(connection.password, '[redigido]')}`,
            ),
          ),
    );
  });
}
export async function snapshot(client, progress = () => {}, exportedTables, countsOnly = false) {
  await client.query("SET TIME ZONE 'UTC'");
  const tables=(await client.query('SELECT tablename FROM pg_tables WHERE schemaname=$1 ORDER BY tablename',[schema])).rows.map(r=>r.tablename);
  const counts = exportedTables?.counts ?? {};
  const tableHashes = exportedTables?.tableHashes ?? {};
  const started = Date.now();
  let completed = 0;
  const total = tables.reduce((sum, table) => sum + 1, 0);
  const report = (label, percent) => {
    const elapsed = (Date.now() - started) / 1000;
    const remaining = percent > 0 ? elapsed * (100 - percent) / percent : null;
    const duration = seconds => seconds < 60 ? `${Math.ceil(seconds)}s` : `${Math.ceil(seconds / 60)}min`;
    progress(`${label}: ${percent}%${remaining === null ? '' : ` · estimativa ${duration(remaining)}`}`);
  };
  if (!exportedTables) report(countsOnly ? 'Contando registros para validar o backup' : 'Analisando tabelas', 0);
  for (const table of exportedTables ? [] : tables) {
    if(!/^[a-z_]+$/.test(table))throw new Error('Tabela fora do escopo.');
    const r = await client.query(`SELECT count(*)::int AS n FROM "${schema}"."${table}"`);
    counts[table] = r.rows[0].n;
    if (!countsOnly) {
      const hash=createHash('sha256');for(let offset=0;;offset+=1000){const rows=await rowsPage(client,table,offset);for(const row of rows)hash.update(JSON.stringify(row.row)+'\n');if(rows.length<1000)break;}tableHashes[table]=hash.digest('hex');
    }
    completed++;
    report(`${countsOnly ? 'Contando registros' : 'Validando dados'} (${table})`, Math.floor(completed * 100 / total));
  }
  const stocks = await client.query(
    `SELECT "branchId","palletTypeId",location,quantity FROM "${schema}".pallet_stock_locations ORDER BY "branchId","palletTypeId",location`,
  );
  const obligations = await client.query(
    `SELECT id,confirmed,settled,awaiting,"qualityPending" FROM "${schema}".pallet_obligations ORDER BY id`,
  );
  return {
    counts,
    tableHashes,
    stockHash: createHash('sha256').update(JSON.stringify(stocks.rows)).digest('hex'),
    obligationHash: createHash('sha256').update(JSON.stringify(obligations.rows)).digest('hex'),
  };
}
export async function primaryKeyColumns(client, table) {
  if (!/^[a-z_]+$/.test(table)) throw new Error('Tabela inválida.');
  const result = await client.query('SELECT a.attname FROM pg_index i JOIN pg_class t ON t.oid=i.indrelid JOIN pg_namespace n ON n.oid=t.relnamespace JOIN LATERAL unnest(i.indkey) WITH ORDINALITY k(attnum,ord) ON true JOIN pg_attribute a ON a.attrelid=t.oid AND a.attnum=k.attnum WHERE n.nspname=$1 AND t.relname=$2 AND i.indisprimary ORDER BY k.ord',[schema,table]);
  const columns = result.rows.map(row => row.attname);
  if (!columns.length || !columns.every(column => /^[a-zA-Z_]+$/.test(column))) throw new Error('Tabela sem chave estável.');
  return columns;
}
export async function rowsPage(client, table, offset = 0, columns = undefined) {
  if (!/^[a-z_]+$/.test(table)) throw new Error('Tabela inválida.');
  const keys = columns ?? await primaryKeyColumns(client, table);
  if (!keys.length || !keys.every(column => /^[a-zA-Z_]+$/.test(column))) throw new Error('Tabela sem chave estável.');
  return (await client.query(`SELECT row_to_json(t) AS row FROM "${schema}"."${table}" t ORDER BY ${keys.map(column => `t."${column}"`).join(',')} LIMIT 1000 OFFSET $1`, [offset])).rows;
}
export async function safeCleanup(directory) {
  const base = path.resolve(root, '.local');
  const resolved = path.resolve(directory);
  if (!resolved.startsWith(base + path.sep) || resolved === base)
    throw new Error('Limpeza recusada fora da pasta temporária do projeto.');
  await fsp.rm(resolved, { recursive: true, force: true });
}
export const client = () => new pg.Client(connection);
