import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { randomBytes, createCipheriv, createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { once } from 'node:events';
import { DatabaseSync, backup as backupSqlite } from 'node:sqlite';
import * as tar from 'tar';
import { root, key, schema, run, snapshot, safeCleanup, client, rowsPage, primaryKeyColumns, storedFileName } from './backup-lib.mjs';
async function archiveAppliedMigrations(db,migrations,stage){
  const applied=await db.query(`SELECT migration_name,checksum FROM "${schema}"._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name`);
  for(const item of applied.rows){
    if(!/^\d+_[a-z_]+$/.test(item.migration_name))throw new Error('Migration fora do escopo.');
    const bytes=await fsp.readFile(path.join(migrations,item.migration_name,'migration.sql'));
    if(createHash('sha256').update(bytes).digest('hex')!==item.checksum)throw new Error('Migration local diverge da versão aplicada no banco.');
    await fsp.writeFile(path.join(stage,'migrations',item.migration_name+'.sql'),bytes,{mode:0o600});
  }
}
const directory = path.resolve(root, process.env.BACKUP_DIRECTORY || '.local/backups');
const stage = path.join(root, '.local', `backup-stage-${randomBytes(8).toString('hex')}`);
await fsp.mkdir(stage, { recursive: true, mode: 0o700 });
await fsp.mkdir(directory, { recursive: true, mode: 0o700 });
const stamp = new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');
const output = path.join(directory, `patrus-${stamp}.pbackup`);
let stageStarted = Date.now();
function progress(label, percent) {
  const elapsed = (Date.now() - stageStarted) / 1000;
  const remaining = percent > 0 ? elapsed * (100 - percent) / percent : null;
  const duration = seconds => seconds < 60 ? `${Math.ceil(seconds)}s` : `${Math.ceil(seconds / 60)}min`;
  console.log(`${label}: ${percent}%${remaining === null ? '' : ` · estimativa ${duration(remaining)}`}`);
}
try {
  const db = client();
  await db.connect();
  try {
    await db.query('BEGIN');
    await db.query("SET LOCAL TIME ZONE 'UTC'");
    const { rows: [lock] } = await db.query(
      "SELECT pg_try_advisory_xact_lock(hashtext('patrus-backup'), hashtext($1)) AS acquired",
      [schema],
    );
    if (!lock.acquired) throw new Error('Já há um backup em andamento neste banco.');
    await db.query("SET LOCAL lock_timeout = '5s'");
    const tables = await db.query('SELECT tablename FROM pg_tables WHERE schemaname=$1', [schema]);
    // Keep the dump and its attachment references consistent through staging.
    await db.query(
      'LOCK TABLE ' +
        tables.rows.map((r) => `"${schema}"."${r.tablename}"`).join(',') +
        ' IN SHARE MODE',
    );
    let format = 'pg-dump';
    let snapshotTables;
    try {
      progress('Gerando dump do banco', 0);
      await run('pg_dump', [
        '--format=custom',
        '--no-owner',
        '--no-privileges',
        `--schema=${schema}`,
        `--file=${path.join(stage, 'database.dump')}`,
      ]);
    } catch (error) {
      if (error.code !== 'ENOENT' || process.env.APP_ENV === 'production') throw error;
      format = 'logical-local';
      progress('Exportando banco local', 0);
      console.log(
        'pg_dump indisponível. Utilizando exportação lógica local com migrations versionadas.',
      );
      await fsp.mkdir(path.join(stage, 'migrations'), { recursive: true });
      const migrations = path.join(root, 'apps/api/prisma/migrations');
      await archiveAppliedMigrations(db,migrations,stage);
      const output = fs.createWriteStream(path.join(stage, 'database.ndjson'), { mode: 0o600 });
      snapshotTables = { counts: {}, tableHashes: {} };
      const tableSizes = await Promise.all(tables.rows.map(async ({ tablename }) => {
        if (!/^[a-z_]+$/.test(tablename)) throw new Error('Tabela fora do escopo da aplicaÃ§Ã£o.');
        const result = await db.query(`SELECT count(*)::bigint AS count FROM "${schema}"."${tablename}"`);
        return { tablename, count: Number(result.rows[0].count) };
      }));
      const totalRows = tableSizes.reduce((sum, table) => sum + table.count, 0);
      let exportedRows = 0;
      progress(`Exportando banco local (${totalRows.toLocaleString('pt-BR')} registros)`, 0);
      for (const table of tables.rows) {
        if (!/^[a-z_]+$/.test(table.tablename))
          throw new Error('Tabela fora do escopo da aplicação.');
        const tableName = table.tablename;
        const primaryKey = await primaryKeyColumns(db, tableName);
        const hash = createHash('sha256');
        let rowCount = 0;
        for (let offset = 0; ; offset += 1000) {
          const batch = await rowsPage(db, tableName, offset, primaryKey);
          for (const entry of batch) {
            const line = JSON.stringify({ table: tableName, row: entry.row }) + '\n';
            hash.update(JSON.stringify(entry.row) + '\n');
            rowCount++;
            if (!output.write(line))
              await once(output, 'drain');
          }
          exportedRows += batch.length;
          const percent = totalRows ? Math.floor(exportedRows * 100 / totalRows) : 100;
          progress(`Exportando ${tableName} (${exportedRows.toLocaleString('pt-BR')}/${totalRows.toLocaleString('pt-BR')} registros)`, percent);
          if (batch.length < 1000) break;
        }
        snapshotTables.counts[tableName] = rowCount;
        snapshotTables.tableHashes[tableName] = hash.digest('hex');
      }
      output.end();
      await once(output, 'finish');
    }
    const manifest = {
      version: 1,
      format,
      createdAt: new Date().toISOString(),
      schema,
      ...(await snapshot(db, message => console.log(message), snapshotTables, format === 'pg-dump')),
      attachments: [],
    };
    await fsp.copyFile(path.join(root, '.env'), path.join(stage, 'environment.env'));
    const attachments = await db.query(`SELECT path FROM "${schema}".attachments`);
    if(tables.rows.some(t=>t.tablename==='ssa_attachments')){
      const evidence=await db.query(`SELECT 'ssa-evidence/'||storage_key::text AS path FROM "${schema}".ssa_attachments`);
      attachments.rows.push(...evidence.rows);
    }
    const storage = path.resolve(root, process.env.STORAGE_PATH || 'storage');
    const pending=tables.rows.some(t=>t.tablename==='data_import_batches')
      ? await db.query(`SELECT id FROM "${schema}".data_import_batches WHERE status='PROCESSING'`) : {rows:[]};
    const localFiles=pending.rows.map(row=>'ssa-imports/'+row.id);
    const apisulSnapshot = path.join(storage, 'apisul', 'snapshot.sqlite');
    if (
      path.resolve(root, process.env.APISUL_SOURCE_DB || '.') === apisulSnapshot &&
      await fsp.access(apisulSnapshot).then(() => true, () => false)
    ) {
      localFiles.push('apisul/snapshot.sqlite');
    }
    await fsp.mkdir(path.join(stage, 'storage'), { recursive: true });
    const files = [...attachments.rows.map(row => row.path), ...localFiles];
    stageStarted = Date.now();
    if (files.length) progress('Copiando anexos', 0);
    let copiedFiles = 0;
    for (const file of files) {
      if (!storedFileName.test(file)) throw new Error('Identificador de arquivo inválido.');
      const sourceFile = path.join(storage, file);
      const target = path.join(stage, 'storage', file);
      const sourceInfo = await fsp.stat(sourceFile).catch(() => null);
      if (!sourceInfo?.isFile()) {
        throw new Error(`Arquivo referenciado pelo banco nÃ£o encontrado: ${sourceFile}`);
      }
      await fsp.mkdir(path.dirname(target),{recursive:true,mode:0o700});
      if (file === 'apisul/snapshot.sqlite') {
        const source = new DatabaseSync(sourceFile, { readOnly: true });
        try {
          await backupSqlite(source, target);
        } finally {
          source.close();
        }
      } else {
        await fsp.copyFile(sourceFile, target);
      }
      const digest = createHash('sha256')
        .update(await fsp.readFile(target))
        .digest('hex');
      manifest.attachments.push({ path: file, sha256: digest });
      copiedFiles++;
      progress(`Copiando anexos (${copiedFiles}/${files.length})`, Math.floor(copiedFiles * 100 / files.length));
    }
    await fsp.writeFile(path.join(stage, 'manifest.json'), JSON.stringify(manifest, null, 2), {
      mode: 0o600,
    });
    await db.query('COMMIT');
  } catch (e) {
    await db.query('ROLLBACK');
    throw e;
  } finally {
    await db.end();
  }
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key, iv);
  const stream = fs.createWriteStream(output, { mode: 0o600, flags: 'wx' });
  stream.write(Buffer.concat([Buffer.from('PATRUSB1'), iv]));
  stageStarted = Date.now();
  progress('Compactando e criptografando backup', 0);
  await pipeline(
    tar.c({ cwd: stage, gzip: true, portable: true }, await fsp.readdir(stage)),
    cipher,
    stream,
  );
  await fsp.appendFile(output, cipher.getAuthTag());
  console.log(
    `Backup criptografado criado: ${output}\nExecute npm run backup:verify -- "${output}" para testar a restauração.`,
  );
  const retention = Math.max(1, Number(process.env.BACKUP_RETENTION_DAYS || 30));
  const names=await fsp.readdir(directory);
  const valid=new Set(names.filter(name=>/^patrus-[\dTZ-]+\.pbackup\.verified\.json$/.test(name))
    .map(name=>name.slice(0,-'.verified.json'.length)));
  const lastVerified=names.filter(name=>valid.has(name)).sort().at(-1);
  for (const name of names)
    if (/^patrus-[\dTZ-]+\.pbackup$/.test(name)) {
      const absolute = path.resolve(directory, name);
      if (!absolute.startsWith(directory + path.sep)) throw new Error('Caminho inválido.');
      if (name!==lastVerified&&Date.now() - (await fsp.stat(absolute)).mtimeMs > retention * 86400000)
        await fsp.unlink(absolute);
    }
} catch (e) {
  await fsp.unlink(output).catch(() => {});
  throw e;
} finally {
  await safeCleanup(stage);
}
