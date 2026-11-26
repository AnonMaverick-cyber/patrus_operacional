import {useState} from 'react';
import {Link} from 'react-router-dom';
import {usePortal} from '../App';
import {save} from '../api';
import {Button,Field,Modal} from '../ui';
import {Access,Grid,Head,Result,WriteForm,display,root,stamp,useFilters,useRead,useWrite,type Row} from './common';
const scopes:Record<string,string>={destination:'Destino final',next_stop:'Próxima parada',unknown:'A confirmar'};
const matches:Record<string,string>={manual:'Manual',unmatched:'Sem correspondência',probable:'Provável',conflict:'Conflitante',confirmed:'Confirmada'};
export function Tracking(){
 const {user}=usePortal(),{params,set,page}=useFilters(),q=useRead('tracking?'+params),{run,busy}=useWrite();
 const [manual,show]=useState(false),[reconcile,choose]=useState<Row|null>(null);
 return <><Head title="Rastreamento Apisul"><Access user={user} action="import">{q.data?.configured&&<Button busy={busy} onClick={()=>run(async()=>{const r=await save('/ssa/tracking/sync',{});if(r.status!=='SUCCESS')throw new Error(r.message||'Sincronização em andamento.');},'Posições sincronizadas.')}>Sincronizar</Button>}<Button variant="secondary" onClick={()=>show(true)}>Registrar posição</Button></Access></Head>
 <Result q={q}>{d=><>
 <p className={'ssa-source '+(d.apisul?.stale?'stale':'')} role="status">
  {d.apisul?.label||'Apisul'} · Última captura válida do Apisul: {stamp(d.apisulLast)}
  {d.last?.source==='MANUAL'?' · Último registro manual: '+stamp(d.last.capturedAt):''}
  {d.apisul?.stale?' · A operação continua com os dados disponíveis.':''}
 </p>
 <section className="panel"><div className="ssa-toolbar"><Field label="Buscar posição"><input value={params.get('q')||''} onChange={e=>set('q',e.target.value)} placeholder="Viagem, localização ou placa"/></Field></div><Grid rows={d.rows} cols={[[ 'Viagem','trip'],['Cavalo','tractor'],['Carretas',r=>[r.trailer,r.trailer2].filter(Boolean).join(' / ')||'—'],['Motorista','driver'],['Origem','origin'],['Destino','destination'],['Localização','location'],['Coordenadas',r=>r.latitude!=null&&r.longitude!=null?r.latitude+', '+r.longitude:'—'],['Km restantes',r=>r.distanceKm==null?'—':display(r.distanceKm)+' · '+(scopes[r.distanceScope]||'A confirmar')],['Próxima parada','nextStop'],['Previsão',r=>r.eta?stamp(r.eta)+' · '+scopes[r.etaScope]:'—'],['Último GPS',r=>stamp(r.observedAt)],['Percentual da fonte',r=>r.progress==null?'—':r.progress+'%'],['Alertas',r=>r.alerts.join(' · ')||'—'],['Vínculo',r=>r.linkedTrip?<Link to={root+'torre?trip='+encodeURIComponent(r.linkedTrip)}>{matches[r.match]} · {r.linkedTrip}</Link>:matches[r.match]],['Conciliação',r=><Access user={user} action="approve"><button className="text-button" onClick={()=>choose(r)}>Conferir vínculo</button></Access>]]}/><div className="table-footer"><span>Página {page}</span><Button variant="ghost" disabled={page===1} onClick={()=>set('page',String(page-1))}>Anterior</Button><Button variant="ghost" disabled={!d.hasMore} onClick={()=>set('page',String(page+1))}>Próxima</Button></div></section><section className="panel ssa-block"><h2>Histórico de sincronizações</h2><Grid rows={d.runs} cols={[[ 'Coleta',r=>stamp(r.capturedAt)],['Recebimento',r=>stamp(r.createdAt)],['Fonte','source'],['Viagens','count'],['Resultado',r=>r.message||r.status]]}/></section></>}</Result>
 {reconcile&&<Modal title={'Conciliar '+reconcile.trip} onClose={()=>choose(null)}><p>Correspondência {matches[reconcile.match]?.toLowerCase()}. Candidatas: {reconcile.candidates?.join(' · ')||'nenhuma'}.</p><WriteForm path="tracking/match" prepare={v=>({...v,trackingTrip:reconcile.trip})} after={()=>choose(null)}><Field label="Viagem atual na base logística"><input name="trip" required/></Field><Field label="Justificativa"><textarea name="note" required minLength={3}/></Field></WriteForm></Modal>}
 {manual&&<Modal title="Registrar posição do Apisul" onClose={()=>show(false)} wide><WriteForm path="tracking/positions" after={()=>show(false)} prepare={v=>{const row:Row={...v,destination:'SSA'};for(const k of ['observedAt','departedAt','eta'])if(v[k])row[k]=v[k]+':00-03:00';for(const k of ['latitude','longitude','distanceKm','progress'])if(v[k]!=null)row[k]=Number(v[k]);return {rows:[row]};}}>
 {[['trip','Número da viagem'],['origin','Origem'],['tractor','Cavalo mecânico'],['trailer','Carreta 1'],['trailer2','Carreta 2'],['driver','Motorista'],['location','Localização informada'],['nextStop','Próxima parada'],['status','Status na origem']].map(([k,l])=><Field label={l} key={k}><input name={k} required={['trip','tractor','location'].includes(k)}/></Field>)}
 {[['distanceKm','Quilômetros restantes'],['progress','Percentual informado'],['latitude','Latitude'],['longitude','Longitude']].map(([k,l])=><Field label={l} key={k}><input type="number" step="any" name={k}/></Field>)}
 {[['distanceScope','Destino da distância'],['etaScope','Destino da previsão']].map(([k,l])=><Field label={l} key={k}><select name={k} defaultValue="unknown">{Object.entries(scopes).map(([v,text])=><option key={v} value={v}>{text}</option>)}</select></Field>)}
 {[['observedAt','Última atualização GPS'],['departedAt','Início da viagem'],['eta','Previsão de chegada']].map(([k,l])=><Field label={l+' (Salvador)'} key={k}><input type="datetime-local" name={k} required={k==='observedAt'}/></Field>)}
 </WriteForm></Modal>}</>;
}

