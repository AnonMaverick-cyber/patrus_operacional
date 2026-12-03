import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import dotenv from 'dotenv';
import pg from 'pg';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
if(!process.env.PATRUS_TEST_ROOT)dotenv.config({path:path.join(root,'.env'),quiet:true});
const connection=new URL(process.env.DATABASE_URL);
const schema=connection.searchParams.get('schema')||'public';
if(!/^[a-z][a-z0-9_]*$/.test(schema))throw Error('Schema inválido.');
const database=new pg.Client({connectionString:connection.toString(),connectionTimeoutMillis:5000});
const run=(args)=>new Promise((resolve,reject)=>{
 const child=spawn(process.execPath,args,{cwd:root,env:{...process.env,CHECKPOINT_DISABLE:'1'},stdio:'inherit',windowsHide:true});
 child.once('error',reject);
 child.once('exit',code=>code===0?resolve():reject(Error('Comando encerrou com código '+code+'.')));
});
try{
 await database.connect();
 // Prevent concurrent starts from applying migrations under a separate backup.
 await database.query("SELECT pg_advisory_lock(hashtext('patrus-migrations'),hashtext($1))",[schema]);
 await database.query(`SET search_path TO "${schema}"`);
 const migrations=await fs.readdir(path.join(root,'apps/api/prisma/migrations'),{withFileTypes:true});
 const ledger=(await database.query("SELECT to_regclass('_prisma_migrations') AS name")).rows[0].name;
 const applied=ledger?(await database.query('SELECT migration_name, finished_at FROM _prisma_migrations WHERE rolled_back_at IS NULL')).rows:[];
 const known=new Set(applied.filter(row=>row.finished_at).map(row=>row.migration_name));
 const directories=migrations.filter(item=>item.isDirectory());
 const pending=directories.some(item=>!known.has(item.name));
 if(known.size&&pending){
   console.log('Gerando backup criptografado antes de aplicar migrations pendentes.');
   await run(['scripts/backup.mjs']);
 }
 const current=known.size>0 && known.size===directories.length && !pending && applied.every(row=>row.finished_at);
 if(!process.argv.includes('--startup') || !current)
   await run(['node_modules/prisma/build/index.js','migrate','deploy','--schema','apps/api/prisma/schema.prisma']);
}finally{
 await database.end();
}
