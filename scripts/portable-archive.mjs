import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = dotenv.parse(fs.readFileSync(path.join(root,'.env')));
const entries = ['.env','.env.example','apps','runtime','node_modules','scripts','docs','storage',
  'package.json','package-lock.json','main.py','iniciar-servidor.cmd','compactar-portal.cmd','README.md'];
if (env.DATABASE_MODE === 'external') throw new Error('Esta instalação usa banco externo. A cópia da pasta não inclui esse banco.');
if (fs.existsSync(path.join(root,'.local/postgres/postmaster.pid')))
  throw new Error('Encerre o PostgreSQL pelo terminal do portal antes de compactar. Se houve queda de energia, inicie e encerre o portal normalmente.');
for (const name of ['.local/postgres','.local/apisul-browser','.local/backups'])
  if (fs.existsSync(path.join(root,name))) entries.push(name);
for (const name of ['apps/web/dist/index.html','apps/api/dist/main.js','runtime/node.exe','.local/postgres/PG_VERSION'])
  if (!fs.existsSync(path.join(root,name))) throw new Error('Arquivo da instalação ausente: '+name);
for(const key of ['STORAGE_PATH','BACKUP_DIRECTORY','APISUL_SOURCE_DB','APISUL_PYTHON_EXECUTABLE','TLS_CERT_PATH','TLS_KEY_PATH','FILE_SCANNER_PATH','PG_BIN']){
  if(!env[key])continue;
  const relative=path.relative(root,path.resolve(root,env[key]));
  if(path.isAbsolute(env[key]) || relative==='..' || relative.startsWith('..'+path.sep))
    throw new Error('Use um caminho relativo dentro do projeto para '+key+' antes de compactar.');
  const item=relative.split(path.sep).join('/');
  if(item && !entries.some(entry=>item===entry||item.startsWith(entry+'/')) && fs.existsSync(path.join(root,item)))entries.push(item);
}
const out = path.join(path.dirname(root),'Patrus-Portal-'+new Date().toISOString().replace(/[:.]/g,'-')+'.zip');
const temp=out+'.partial';
const control=path.join(root,'.local/postgres/global/pg_control');
const before=fs.statSync(control,{bigint:true}).mtimeNs;
const archive=spawnSync('tar.exe',['--format','zip','-cf',temp,'--exclude','node_modules/@patrus',
  '--exclude','*/__pycache__','--exclude','*/.cache',...entries],{cwd:root,stdio:'inherit'});
if(archive.status!==0 || fs.existsSync(path.join(root,'.local/postgres/postmaster.pid')) ||
   fs.statSync(control,{bigint:true}).mtimeNs!==before){
  fs.rmSync(temp,{force:true});
  throw new Error('Não foi possível concluir a cópia com o banco parado.');
}
fs.renameSync(temp,out);
console.log('Pacote pronto em '+out);
