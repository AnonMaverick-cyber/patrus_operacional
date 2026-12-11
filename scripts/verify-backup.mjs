import { isDeepStrictEqual } from 'node:util';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { randomBytes, createDecipheriv, createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import * as tar from 'tar';
import pg from 'pg';
import {
  root,
  key,
  connection,
  environment,
  run,
  snapshot,
  safeCleanup,
  schema,
  storedFileName,
} from './backup-lib.mjs';
const file = path.resolve(process.argv[2] || '');
const info = await fsp.stat(file);
if (!info.isFile() || info.size < 36) throw new Error('Informe o arquivo .pbackup a verificar.');
const stage = path.join(root, '.local', `restore-stage-${randomBytes(8).toString('hex')}`);
await fsp.mkdir(stage, { recursive: true, mode: 0o700 });
const name = `patrus_restore_check_${Date.now()}_${randomBytes(3).toString('hex')}`;
if (!/^patrus_restore_check_\d+_[a-f0-9]{6}$/.test(name) || name === connection.database)
  throw new Error('Banco de restauração inseguro.');
const admin = new pg.Client(connection);
let created = false;
try {
  const handle = await fsp.open(file, 'r');
  const header = Buffer.alloc(20),
    tag = Buffer.alloc(16);
  await handle.read(header, 0, 20, 0);
  await handle.read(tag, 0, 16, info.size - 16);
  await handle.close();
  if (header.subarray(0, 8).toString() !== 'PATRUSB1')
    throw new Error('Formato de backup inválido.');
  const decipher = createDecipheriv('aes-256-gcm', key, header.subarray(8));
  decipher.setAuthTag(tag);
  const archive = path.join(stage, 'archive.tar.gz');
  await pipeline(
    fs.createReadStream(file, { start: 20, end: info.size - 17 }),
    decipher,
    fs.createWriteStream(archive, { mode: 0o600 }),
  );
  // Authentication completes before extraction; tar rejects paths outside the staging directory.
  await tar.x({
    cwd: stage,
    file: archive,
    strict: true,
    preservePaths: false,
    filter: (name) =>
      [
        'database.dump',
        'database.ndjson',
        'environment.env',
        'manifest.json',
        'storage',
        'storage/',
        'storage/ssa-evidence',
        'storage/ssa-evidence/',
        'storage/ssa-imports',
        'storage/ssa-imports/',
        'storage/apisul',
        'storage/apisul/',
        'migrations',
        'migrations/',
      ].includes(name) ||
      (name.startsWith('storage/') && storedFileName.test(name.slice('storage/'.length))) ||
      /^migrations\/\d+_[a-z_]+\.sql$/.test(name),
  });
  const manifest = JSON.parse(await fsp.readFile(path.join(stage, 'manifest.json'), 'utf8'));
  if (manifest.schema !== schema) throw new Error('Schema do backup difere do schema configurado.');
  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}"`);
  created = true;
  const restored = new pg.Client({ ...connection, database: name });
  await restored.connect();
  if (manifest.format === 'logical-local') {
    if (process.env.APP_ENV === 'production')
      throw new Error(
        'Restauração lógica local exige ambiente de desenvolvimento. Utilize pg_restore para backups corporativos.',
      );
    await restored.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"; SET search_path TO "${schema}"`);
    // Older archives also bundled pending migration files. Reconstruct the
    // schema actually present in the backup, never a future schema from disk.
    const applied=new Map();
    for await(const line of createInterface({input:fs.createReadStream(path.join(stage,'database.ndjson')),crlfDelay:Infinity})){
      if(!line)continue;const entry=JSON.parse(line);
      if(entry.table==='_prisma_migrations'&&entry.row.finished_at&&!entry.row.rolled_back_at)
        applied.set(entry.row.migration_name,entry.row.checksum);
    }
    if(!applied.size)throw new Error('Backup sem histórico de migrations aplicadas.');
    for(const [migration,checksum] of [...applied].sort(([a],[b])=>a.localeCompare(b))){
      if(!/^\d+_[a-z_]+$/.test(migration))throw new Error('Migration inválida no backup.');
      const bytes=await fsp.readFile(path.join(stage,'migrations',migration+'.sql'));
      if(createHash('sha256').update(bytes).digest('hex')!==checksum)throw new Error('Migration diverge do histórico aplicado.');
      await restored.query(bytes.toString('utf8'));
    }
    await restored.query(
      'CREATE TABLE _prisma_migrations (id varchar(36) PRIMARY KEY, checksum varchar(64) NOT NULL, finished_at timestamptz, migration_name varchar(255) NOT NULL, logs text, rolled_back_at timestamptz, started_at timestamptz NOT NULL DEFAULT now(), applied_steps_count integer NOT NULL DEFAULT 0)',
    );
    const jsonTypes = await restored.query(
      "SELECT table_name,column_name FROM information_schema.columns WHERE table_schema=$1 AND data_type IN ('json','jsonb')",
      [schema],
    );
    const jsonColumns = new Set(jsonTypes.rows.map((r) => `${r.table_name}.${r.column_name}`));
    await restored.query('BEGIN; SET LOCAL session_replication_role = replica');
    try {
      for await (const line of createInterface({
        input: fs.createReadStream(path.join(stage, 'database.ndjson')),
        crlfDelay: Infinity,
      })) {
        if (!line) continue;
        const entry = JSON.parse(line);
        if (!/^[a-z_]+$/.test(entry.table)) throw new Error('Tabela inválida no backup.');
        const columns = Object.keys(entry.row);
        if (!columns.every((c) => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(c)))
          throw new Error('Coluna inválida no backup.');
        const values = columns.map((c) => {
          const v = entry.row[c];
          if (jsonColumns.has(`${entry.table}.${c}`)) return v === null ? null : JSON.stringify(v);
          if(Array.isArray(v))return v;
          return v && typeof v === 'object' ? JSON.stringify(v) : v;
        });
        await restored.query(
          `INSERT INTO "${schema}"."${entry.table}" (${columns.map((c) => '"' + c + '"').join(',')}) VALUES (${columns.map((_, i) => '$' + (i + 1)).join(',')})`,
          values,
        );
      }
      await restored.query('COMMIT');
      // Explicit IDs in a logical restore do not advance PostgreSQL sequences.
      // Restore their next values too, otherwise the first new operational
      // event can collide with an existing seq after recovery.
      const generated=await restored.query("SELECT table_name,column_name FROM information_schema.columns WHERE table_schema=$1 AND (column_default LIKE 'nextval(%' OR is_identity='YES')",[schema]);
      for(const {table_name:table,column_name:column} of generated.rows){
        if(!/^[a-z_][a-z0-9_]*$/i.test(table)||!/^[a-z_][a-z0-9_]*$/i.test(column))throw new Error('Identificador de sequência inválido.');
        const sequence=(await restored.query('SELECT pg_get_serial_sequence($1,$2) seq',[`"${schema}"."${table}"`,column])).rows[0].seq;
        if(sequence)await restored.query(`SELECT setval($1::regclass,greatest(1,coalesce((SELECT max("${column}") FROM "${schema}"."${table}"),0)),EXISTS(SELECT 1 FROM "${schema}"."${table}"))`,[sequence]);
      }
    } catch (e) {
      await restored.query('ROLLBACK');
      await restored.end();
      throw e;
    }
  } else
    await run(
      'pg_restore',
      [
        '--clean',
        '--if-exists',
        '--no-owner',
        '--no-privileges',
        '--exit-on-error',
        `--dbname=${name}`,
        path.join(stage, 'database.dump'),
      ],
      { ...environment, PGDATABASE: name },
    );
  const countsOnly = manifest.format === 'pg-dump' && Object.keys(manifest.tableHashes ?? {}).length === 0;
  const restoredSnapshot = await snapshot(restored, undefined, undefined, countsOnly);
  await restored.end();
  for (const field of ['counts', 'stockHash', 'obligationHash',...(manifest.tableHashes?['tableHashes']:[])])
    if (!isDeepStrictEqual(restoredSnapshot[field], manifest[field]))
      throw new Error(`Restauração divergente: ${field}`);
  for (const attachment of manifest.attachments) {
    if(!storedFileName.test(attachment.path))throw new Error('Caminho de arquivo inválido no backup.');
    const filename = path.join(stage, 'storage', attachment.path);
    const digest = createHash('sha256').update(await fsp.readFile(filename)).digest('hex');
    if (digest !== attachment.sha256) throw new Error('Anexo restaurado com conteúdo divergente.');
    if (attachment.path === 'apisul/snapshot.sqlite') {
      const source = new DatabaseSync(filename, { readOnly: true });
      try {
        const checks = source.prepare('PRAGMA quick_check').all();
        if (checks.length !== 1 || checks[0].quick_check !== 'ok')
          throw new Error('Captura SQLite do Apisul inconsistente no backup.');
      } finally {
        source.close();
      }
    }
  }
  const report = {
    status: 'verified',
    backup: file,
    verifiedAt: new Date().toISOString(),
    ...restoredSnapshot,
    attachmentsVerified: manifest.attachments.length,
  };
  const reportPath = file + '.verified.json';
  await fsp.writeFile(reportPath, JSON.stringify(report, null, 2));
  console.log(
    `Restauração testada com sucesso. Banco, saldos e anexos conferidos. Relatório: ${reportPath}`,
  );
} finally {
  if (created) await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
  await admin.end().catch(() => {});
  await safeCleanup(stage);
}
