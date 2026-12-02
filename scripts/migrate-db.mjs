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
 const applied=ledger?(await database.query('SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL')).rows:[];
 const known=new Set(applied.map(row=>row.migration_name));
 if(known.size&&migrations.some(item=>item.isDirectory()&&!known.has(item.name))){
   console.log('Gerando backup criptografado antes de aplicar migrations pendentes.');
   await run(['scripts/backup.mjs']);
 }
 await run(['node_modules/prisma/build/index.js','migrate','deploy','--schema','apps/api/prisma/schema.prisma']);
}finally{
 await database.end();
}
