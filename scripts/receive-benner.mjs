import {readFile,stat} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {setTimeout as wait} from 'node:timers/promises';

const args=process.argv.slice(2);
const config=JSON.parse((await readFile(args[0]||'.local/benner-profiles.json','utf8')).replace(/^\uFEFF/,''));
const portal=new URL(config.portal);
if(!['127.0.0.1','[::1]'].includes(portal.hostname)||!['http:','https:'].includes(portal.protocol)||portal.username||portal.password)throw Error('Informe o portal local pelo IP de loopback.');
async function receive(profile){
  const file=path.basename(profile.localFile);
  if(profile.importer!=='unshipped'||profile.branch!=='SSA'||!file||file!==profile.localFile||!file.toLowerCase().endsWith('.xlsx')||!path.isAbsolute(profile.inbox)||!profile.coverage?.trim())throw Error('Perfil sem configuração de recebimento válida.');
  const source=path.join(profile.inbox,file);
  // The producing process writes the ready manifest only after closing the workbook.
  let manifest;
  try{manifest=JSON.parse((await readFile(source+'.ready.json','utf8')).replace(/^\uFEFF/,''));}catch(e){if(e.code==='ENOENT')return;throw e;}
  const meta=await stat(source);
  if(!meta.isFile()||meta.size>16*1024**2||meta.size!==manifest.bytes||manifest.coverage!==profile.coverage)throw Error('Tamanho ou cobertura divergente do manifesto de recebimento.');
  const buffer=await readFile(source);
  if(createHash('sha256').update(buffer).digest('hex')!==manifest.sha256)throw Error('Transferência incompleta ou hash divergente.');
  const username=process.env.BENNER_RECEIVER_USER,password=process.env.BENNER_RECEIVER_PASSWORD;
  if(!username||!password)throw Error('Configure a conta de importação autorizada no ambiente do processo.');
  const endpoint=s=>new URL('/api/'+s,portal);
  const login=await fetch(endpoint('auth/login'),{method:'POST',redirect:'error',headers:{'content-type':'application/json'},body:JSON.stringify({username,password})});
  if(!login.ok)throw Error('Falha ao autenticar a conta autorizada ('+login.status+').');
  const {csrf}=await login.json();
  const headers={cookie:login.headers.getSetCookie().map(c=>c.split(';')[0]).join('; '),'x-csrf-token':csrf};
  try{
    const form=new FormData();form.append('file',new Blob([buffer]),file);
    const response=await fetch(endpoint('ssa/imports/unshipped/preview'),{method:'POST',redirect:'error',headers,body:form});
    if(!response.ok)throw Error('Falha na prévia ('+response.status+').');
    const preview=await response.json();
    if(preview.errors.length)throw Error('Prévia bloqueada: '+preview.errors.length+' inconsistências.');
    if(profile.publish===true){
      const publish=await fetch(endpoint('ssa/imports/unshipped/'+preview.id+'/publish'),{method:'POST',redirect:'error',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({coverage:profile.coverage})});
      if(!publish.ok)throw Error('Publicação recusada ('+publish.status+').');
    }
    console.log(new Date().toISOString(),profile.name,profile.publish?'publicado':'validado',preview.documents,'documentos');
  }finally{await fetch(endpoint('auth/logout'),{method:'POST',redirect:'error',headers});}
}
const enabled=config.profiles.filter(p=>p.enabled===true);
if(!enabled.length)console.log('Nenhum perfil habilitado.');
await Promise.all(enabled.map(async p=>{
  if(!(Number.isInteger(p.intervalMinutes)&&p.intervalMinutes>=1))throw Error('Intervalo de atualização inválido.');
  do{
    try{await receive(p);}catch(e){console.error(p.name,e.message);if(!args.includes('--watch'))process.exitCode=1;}
    if(!args.includes('--watch'))break;
    await wait(p.intervalMinutes*60000);
  }while(true);
}));
