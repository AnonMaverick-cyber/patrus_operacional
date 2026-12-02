import {useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Link,useSearchParams} from 'react-router-dom';
import {RefreshCw} from 'lucide-react';
import {usePortal} from './App';
import {api,can,save} from './api';
import {Button,useFeedback,Skeleton} from './ui';

const stamp=(s?:string)=>s?new Date(s).toLocaleString('pt-BR',{timeZone:'America/Bahia'}):'—';
export function TrackingPage() {
  const {user,refresh}=usePortal(),{toast}=useFeedback();
  const [params,setParams]=useSearchParams(),[busy,setBusy]=useState(false);
  const q=params.get('q')||'', page=Number(params.get('page'))||1;
  const {data,error,isPending}=useQuery({queryKey:['tracking',params.toString()],queryFn:()=>api('/tracking?'+params),refetchInterval:60000,enabled:can(user,'apisul')});
  const filter=(k:string,v:string)=>{const p=new URLSearchParams(params);if(k!=='page')p.delete('page');v?p.set(k,v):p.delete(k);setParams(p,{replace:true});};
  if(!can(user,'apisul'))return <h1>Acesso restrito</h1>;
  return <><div className="page-heading"><div><h1>Monitoramento Apisul</h1><p>Viagens com destino final Salvador — SSA</p></div>{data?.configured && can(user,'apisul','import')&&<Button busy={busy} onClick={async()=>{setBusy(true);try{const r=await save('/tracking/sync',{});await refresh();toast(r.status==='SUCCESS'?'Posições conferidas.':r.message||'Sincronização em andamento.',r.status==='FAILED');}catch(e:any){toast(e.message,true);}finally{setBusy(false);}}}><RefreshCw size={15}/>Sincronizar</Button>}</div>
  {error && <p role="alert">{error.message}</p>}
  {isPending?<Skeleton/>:data&&<><div className={'notice '+(data.stale?'amber':'')}><span>{data.last?'Última captura na origem em '+stamp(data.last.capturedAt):'Aguardando a primeira captura confirmada.'}{data.stale?' · Posição desatualizada':''}{data.configured?' · Consulta a cada '+data.minutes+' minutos':' · Coletor automático sem configuração nesta filial'}</span></div>
  <section className="panel data-panel"><div className="table-toolbar"><input aria-label="Pesquisar viagens" placeholder="Viagem, placa, motorista ou origem" value={q} onChange={e=>filter('q',e.target.value)}/><label><input type="checkbox" checked={params.get('link')==='missing'} onChange={e=>filter('link',e.target.checked?'missing':'')}/> Sem vínculo operacional</label></div>
  <div className="table-scroll" tabIndex={0} role="region" aria-label="Viagens para Salvador"><table><thead><tr>{['Viagem','Origem → destino','Motorista','Cavalo / carreta','Progresso','Restante','Última localização','Próxima parada','Previsão no destino','Saída','Atualização GPS','Status','Vínculo'].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{data.rows.map((r:any)=><tr key={r.id}><td>{r.trip}</td><td>{r.origin||'—'} → {r.destination}</td><td>{r.driver||'—'}</td><td>{r.tractor} / {r.trailer||'—'}</td><td>{r.progress==null?'—':r.progress+'%'}</td><td>{r.distanceKm==null?'—':r.distanceKm+' km'}</td><td>{r.location||'—'}</td><td>{r.nextStop||'—'}</td><td>{stamp(r.eta)}</td><td>{stamp(r.departedAt)}</td><td>{stamp(r.observedAt)}</td><td>{r.status||'—'}</td><td>{r.link?<Link to={'/'+r.link.module+'?q='+encodeURIComponent(r.link.code)}>{r.link.code}</Link>:r.ambiguous?'Conferir vínculos':'Sem vínculo'}</td></tr>)}</tbody></table></div>{!data.total&&<p className="empty">Nenhuma viagem para os filtros selecionados.</p>}<div className="table-toolbar"><small>{data.total} viagens</small><Button variant="ghost" disabled={page<=1} onClick={()=>filter('page',String(page-1))}>Anterior</Button><Button variant="ghost" disabled={page*30>=data.total} onClick={()=>filter('page',String(page+1))}>Próxima</Button></div></section>
  <section className="panel detail-obligations"><h3>Histórico de sincronizações</h3><div className="table-scroll" tabIndex={0} role="region" aria-label="Histórico de sincronizações"><table><thead><tr><th>Verificação</th><th>Fonte</th><th>Captura</th><th>Viagens</th><th>Resultado</th></tr></thead><tbody>{data.runs.map((r:any)=><tr key={r.id}><td>{stamp(r.createdAt)}</td><td>{r.source}</td><td>{stamp(r.capturedAt)}</td><td>{r.count}</td><td>{r.status==='SUCCESS'?'Concluída':r.message}</td></tr>)}</tbody></table></div></section></>}</>;
}
