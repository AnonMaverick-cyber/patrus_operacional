import {usePortal} from '../App';
import {api,can,number} from '../api';
import {Button,Field} from '../ui';
import {Grid,Result,stamp,useRead,useWrite} from './common';
export function OperationalAttachments({kind,id}:{kind:'document'|'appointment'|'unloading'|'unshipped';id:string}){
 const {user}=usePortal(),query=new URLSearchParams({kind,id}),q=useRead('evidence?'+query),{busy,run}=useWrite();
 const writable=can(user,'operational',kind==='unshipped'?'edit':kind==='document'?'treat':kind==='appointment'?'schedule':'unload');
 return <section className="panel ssa-block"><h2>Anexos e evidências</h2><Result q={q}>{d=><Grid rows={d.rows} cols={[[ 'Arquivo',r=><a href={'/api/ssa/evidence/'+r.id} download>{r.filename}</a>],['Tipo','mime'],['Tamanho',r=>number(r.size)+' bytes'],['Recebido',r=>stamp(r.createdAt)]]}/>}</Result>
 {writable&&<form className="ssa-form" onSubmit={e=>{e.preventDefault();const form=e.currentTarget,f=new FormData(form);void run(async()=>{await api('/ssa/evidence?'+query,{method:'POST',body:f});form.reset();},'Evidência armazenada.');}}><Field label="Anexar PDF, PNG ou JPEG"><input type="file" name="file" accept="application/pdf,image/png,image/jpeg" required/></Field><Button busy={busy}>Salvar evidência</Button></form>}</section>;
}
