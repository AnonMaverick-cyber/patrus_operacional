import {useCallback,useEffect,useRef,useState,type CSSProperties,type RefObject} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Link} from 'react-router-dom';
import {Activity,AlertTriangle,ArrowDownToLine,CalendarClock,ChartNoAxesCombined,ChevronLeft,ChevronRight,Clock3,FileText,LogOut,MapPin,Maximize,Package,Pause,Play,RadioTower,RefreshCw,Truck,Warehouse,WifiOff} from 'lucide-react';
import {usePortal} from '../App';
import {Button,Modal,useFeedback} from '../ui';
import {api,number} from '../api';
import {root,stamp} from './common';
import {TVBars,TVChartBox,TVDonut,TVEmpty,TVTrend} from './TVCharts';
import type {TVPayload,TVSection,TVTrip,TVUnload} from './tv-types';
import './operational-tv.css';

const icons:Record<string,typeof Truck>={summary:ChartNoAxesCombined,tower:Truck,tracking:MapPin,docks:Warehouse,deadlines:CalendarClock,appointments:CalendarClock,priorities:AlertTriangle,productivity:Activity};
const metricIcons=[Truck,Clock3,ArrowDownToLine,MapPin,FileText,AlertTriangle,CalendarClock,CalendarClock];
const date=(v:string)=>v.slice(8,10)+'/'+v.slice(5,7);
const time=(v:string)=>new Date(v).toLocaleString('pt-BR',{timeZone:'America/Bahia',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});

function useCapacity(ref:RefObject<HTMLDivElement|null>,id?:string){
 const [capacity,setCapacity]=useState(8);
 useEffect(()=>{const el=ref.current;if(!el)return;
   const measure=()=>{const row=el.querySelector<HTMLElement>('.tv-row-measure'),card=el.querySelector<HTMLElement>('.tv-card-measure');
     const cards=['tracking','docks'].includes(id||'');
     const h=(cards?card:row)?.getBoundingClientRect().height||48;
     const style=getComputedStyle(el);
     const height=el.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom);
     const width=el.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
     const tableHead=el.querySelector('thead')?.getBoundingClientRect().height||34;
     const footer=el.querySelector('.tv-table-summary')?.getBoundingClientRect().height||28;
     const count=id==='appointments'?Math.max(3,Math.floor(el.clientWidth/100)):cards?(width>=1500?3:width>=860?2:1)*Math.max(1,Math.floor((height+12)/(h+12))):Math.max(1,Math.floor((height-tableHead-footer-2)/h));
     setCapacity(count);
   };
   const observer=new ResizeObserver(measure);observer.observe(el);measure();return()=>observer.disconnect();
 },[ref,id]);
 return capacity;
}
function PlatePair({first,second}:{first:string|null;second?:string|null}){
 return <>{first&&<span>{first}</span>}{second&&<span>{first&&<i>+ </i>}{second}</span>}</>;
}
function TripTable({rows,total,priorities=false}:{rows:TVTrip[];total:number;priorities?:boolean}){
 return <div className="tv-table-wrap"><table className={'tv-trip-table'+(priorities?' is-priorities':'')} aria-label={priorities?'Viagens prioritárias':'Viagens da operação'}><thead><tr><th>Carreta / viagem</th><th>{priorities?'Prioridade / motivo':'Etapa operacional'}</th><th className="tv-line-col">Linha</th><th>Volumes</th><th className="tv-doc-col">Documentos</th><th>Vencidos</th><th>Hoje</th><th className="tv-tomorrow">Amanhã</th></tr></thead><tbody>{rows.map(r=><tr key={r.trip}><td>{r.trailer1||r.trailer2?<strong className="tv-trip-plates"><PlatePair first={r.trailer1} second={r.trailer2}/></strong>:<strong>A definir</strong>}<span>{r.trip}</span></td><td>{priorities?<><b className={'tv-priority '+r.priority}>{r.priority}</b><span className="tv-reason">{r.reasons.join(' · ')||'Consultar critério operacional na Torre'}</span></>:<span className={'tv-stage '+r.statusKey}>{r.status}</span>}</td><td className="tv-line-col">{r.line||'—'}</td><td className="tv-numeric">{number(r.volumes)}</td><td className="tv-numeric tv-doc-col">{number(r.docs)}</td><td className={'tv-numeric'+(r.overdue?' tv-danger':'')} data-empty={r.overdue === 0}><b className="tv-overdue-value">{number(r.overdue)}</b></td><td className="tv-numeric" data-empty={r.today === 0}>{number(r.today)}</td><td className="tv-numeric tv-tomorrow" data-empty={r.tomorrow === 0}>{number(r.tomorrow)}</td></tr>)}</tbody></table><div className="tv-table-summary"><span>{number(total)} viagens na consulta completa</span><span>Todos os registros participam da rotação</span></div></div>;
}
function ArrivalCards({rows}:{rows:TVTrip[]}){
 return <div className="tv-operational-cards">{rows.map(r=><article className="tv-arrival-card" key={r.trip}><div className="tv-card-top"><Truck aria-hidden="true"/><div><h3 className="tv-trip-plates">{r.trailer1||r.trailer2?<PlatePair first={r.trailer1} second={r.trailer2}/>:'Carreta a definir'}</h3><span>{r.trip}</span></div><span className={'tv-gps'+(r.gpsStale?' is-old':'')}>{r.trackingLabel||(r.gpsStale?'GPS sem atualização':'GPS atualizado')}</span></div><div className="tv-location"><MapPin aria-hidden="true"/><span>{r.location||'Aguardando posição conciliada'}</span></div><div className="tv-arrival-bottom"><div><small>{r.historicalArrival?'Última distância até SSA':'Distância até SSA'}</small><strong>{r.distanceKm==null?'Sem distância informada':number(r.distanceKm)+' km'}</strong></div><div><small>{r.historicalArrival?'Última previsão em SSA':'Previsão em SSA'}{!r.historicalArrival&&r.gpsStale&&r.eta?' · desatualizada':''}</small><strong>{r.eta?time(r.eta):'Sem previsão informada'}</strong></div></div><small className="tv-card-source">Última posição: {stamp(r.observedAt||undefined)}</small></article>)}</div>;
}
type PendingDocument = {id:string; document:string|null; type:string|null; series:string|null; volumes:number; currentBranch:string|null; status:string|null};

function PendingDocuments({unload,onClose}:{unload:TVUnload;onClose:()=>void}){
 const {user}=usePortal();
 const query=useQuery<PendingDocument[],Error>({
   queryKey:['ssa',user.id,user.branchId,'pending-unload',unload.trip],
   queryFn:({signal})=>api('/ssa/unloads/'+encodeURIComponent(unload.trip)+'/pending-documents',{signal}),
   refetchInterval:30000,
 });
 const rows=query.data;
 return <Modal wide title={'Documentos pendentes · '+(unload.trailer1||unload.trip)} subtitle={'Viagem '+unload.trip} onClose={onClose}>
   {query.isError&&<p role="alert">Falha ao atualizar os documentos. <button type="button" onClick={()=>void query.refetch()}>Tentar novamente</button></p>}
   {query.isPending&&<p role="status">Consultando os documentos…</p>}
   {rows&&(rows.length===0?<p>Nenhum documento com volumes pendentes.</p>:<>
     <p><strong>{number(rows.reduce((sum,row)=>sum+row.volumes,0))} volumes restantes</strong> em {number(rows.length)} {rows.length===1?'documento':'documentos'}.</p>
     <div className="tv-pending-table"><table><thead><tr><th>Documento</th><th>Volumes</th><th>Filial atual</th><th>Status</th></tr></thead>
       <tbody>{rows.map(row=><tr key={row.id}><th scope="row">{[row.type,row.document].filter(Boolean).join(' ')||'Não informado'}{row.series&&<small>Série {row.series}</small>}</th><td>{number(row.volumes)}</td><td>{row.currentBranch||'Não informada'}</td><td>{row.status||'Não informado'}</td></tr>)}</tbody>
     </table></div>
   </>)}
 </Modal>;
}

type OpenPending = (row:TVUnload)=>void;
function UnloadCards({rows,fleet,onPending}:{rows:TVUnload[];fleet:TVTrip[];onPending?:OpenPending}){
 const trailers=new Map(fleet.map(r=>[r.trip,r]));
 return <div className="tv-operational-cards">{rows.map(u=><article className="tv-unload-card" key={u.trip}><div className="tv-card-top"><Package aria-hidden="true"/><div><h3 className="tv-trip-plates">{u.trailer1||trailers.get(u.trip)?.trailer2?<PlatePair first={u.trailer1} second={trailers.get(u.trip)?.trailer2}/>:u.trip}</h3><span>{u.trip}{u.dock?' · '+u.dock:''}</span></div><b className="tv-unload-percent">{u.progress==null?'—':number(Math.floor(1000 * u.confirmed / u.expected) / 10)+'%'}</b></div><div className="tv-unload-state"><span>{u.status}</span><span>{u.source}</span></div>{u.progress!=null?<div className="tv-unload-track" role="progressbar" aria-label={'Progresso da descarga '+u.trip} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100,Math.max(0,u.progress))} aria-valuetext={number(u.confirmed)+' de '+number(u.expected)+' volumes comprovados'}><i style={{width:Math.min(100,Math.max(0,u.progress))+'%'}}/></div>:<p className="tv-chart-note">Sem quantidade inicial válida para estimar progresso.</p>}<div className="tv-unload-numbers">{[['Iniciais',u.expected],['Confirmados',u.confirmed],['Restantes',u.remaining]].map(([label,value])=>label==='Restantes'&&u.remaining>0&&u.source==='Conciliação Benner'&&onPending
 ? <button key={label} type="button" className="tv-remaining" aria-haspopup="dialog" aria-label={'Restantes: '+number(u.remaining)+' volumes · '+(u.trailer1||u.trip)} onClick={()=>onPending(u)}><small>{label}</small><strong>{number(u.remaining)}</strong></button>
 : <div key={label}><small>{label}</small><strong>{number(Number(value))}</strong></div>)}</div><small className="tv-card-source">{u.unknown>0?number(u.unknown)+' volumes a conciliar · ':''}{u.transferred>0?number(u.transferred)+' em outra viagem sem confirmação de descarga · ':''}Atualização: {stamp(u.updatedAt||undefined)}</small></article>)}</div>;
}
function PanelContent({d,section,page,capacity,onPending}:{d:TVPayload;section:TVSection;page:number;capacity:number;onPending?:OpenPending}){
 const start=page*capacity;
 const volumes=section.rows.find(r=>r.key==='volumes')?.value;
 switch(section.id){
   case 'summary': return <div className="tv-overview-grid"><TVChartBox title="Viagens por etapa" detail={typeof volumes==='number'?number(volumes)+' volumes na base':'Operação atual'}><TVDonut rows={d.charts.stages}/></TVChartBox><TVChartBox title="Documentos por vencimento" detail="Documentos em aberto"><TVBars rows={d.charts.deadlines}/></TVChartBox><TVChartBox title="Evolução da operação" detail="Histórico observado" className="tv-overview-trend"><TVTrend rows={d.charts.history}/></TVChartBox></div>;
   case 'tower': return d.fleet.length?<TripTable rows={d.fleet.slice(start,start+capacity)} total={d.fleet.length}/>:<TVEmpty/>;
   case 'tracking': return d.arrivals.length?<ArrivalCards rows={d.arrivals.slice(start,start+capacity)}/>:<TVEmpty>Nenhuma viagem em transferência na consulta atual.</TVEmpty>;
   case 'docks': return d.unloads.length?<UnloadCards fleet={d.fleet} onPending={onPending} rows={d.unloads.slice(start,start+capacity)}/>:<TVEmpty>Sem descargas com conferência ou histórico de volumes disponível.</TVEmpty>;
   case 'deadlines': return <div className="tv-deadline-layout"><TVChartBox title="Distribuição dos prazos" detail="Quantidade de documentos"><TVBars rows={d.charts.deadlines}/></TVChartBox><div className="tv-deadline-aside">{section.rows.map((r,i)=><article className={i<3?'tv-deadline-critical':''} key={r.label}><span>{r.label}</span><strong>{typeof r.value==='number'?number(r.value):'—'}</strong><small>{typeof r.value==='string'?r.value:r.unit}</small></article>)}</div></div>;
   case 'appointments': return <TVChartBox title="Próximas janelas confirmadas" detail="Agendamentos por dia"><TVBars rows={d.charts.appointments.slice(start,start+capacity).map(r=>({...r,label:date(r.label)}))} unit="agendamentos"/></TVChartBox>;
   case 'priorities': return d.priorities.length?<TripTable rows={d.priorities.slice(start,start+capacity)} total={d.priorities.length} priorities/>:<TVEmpty>Nenhuma viagem com prioridade P0, P1 ou P2 na consulta atual.</TVEmpty>;
   case 'productivity': return <div className="tv-productivity-layout"><div className="tv-production-metrics">{section.rows.map((r,i)=>{const Icon=[Truck,Package,Activity,Clock3,Warehouse][i]||Activity;return <article key={r.label}><Icon aria-hidden="true"/><span>{r.label}</span><strong>{typeof r.value==='number'?number(r.value):'—'}</strong><small>{typeof r.value==='string'?r.value:r.unit}</small></article>;})}</div><TVChartBox title="Volumes em SSA ao longo do tempo" detail="Retratos históricos"><TVTrend rows={d.charts.history} field="volumes" label="volumes em SSA"/></TVChartBox></div>;
   default:return <TVEmpty/>;
 }
}

function rotatingRowCount(data:TVPayload, id?:string) {
  if (id === 'tower') return data.fleet.length;
  if (id === 'tracking') return data.arrivals.length;
  if (id === 'docks') return data.unloads.length;
  if (id === 'priorities') return data.priorities.length;
  if (id === 'appointments') return data.charts.appointments.length;
  return 0;
}

export function TV({onLogout}:{onLogout?:()=>void}){
 const {user}=usePortal(),{toast}=useFeedback();
 const q=useQuery<TVPayload,Error>({queryKey:['ssa',user.id,user.branchId,'tv'],queryFn:({signal})=>api('/ssa/tv',{signal}),refetchInterval:30000,refetchIntervalInBackground:true,retry:2,retryDelay:n=>Math.min(1000*2**n,10000)});
 const ref=useRef<HTMLDivElement>(null),body=useRef<HTMLDivElement>(null),idleTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const [clock,tick]=useState(new Date()),[index,setIndex]=useState(0),[page,setPage]=useState(0),[paused,setPaused]=useState(false),[cycle,setCycle]=useState(0),[idle,setIdle]=useState(false),[online,setOnline]=useState(navigator.onLine);
 const [pending,setPending]=useState<TVUnload|null>(null);
 const d=q.data,sections=d?.sections||[],active=index%Math.max(1,sections.length),section=sections[active];
 const capacity=useCapacity(body,section?.id);
 const paged=!!section&&['tower','tracking','docks','priorities','appointments'].includes(section.id);
  const totalPages=paged?Math.max(1,Math.ceil(rotatingRowCount(d!,section?.id)/capacity)):1,currentPage=Math.min(page,totalPages-1);
 const seconds=Math.min(120,Math.max(5,d?.panelSeconds?.[section?.id||'']||d?.seconds||15));
 const wake=useCallback(()=>{setIdle(false);if(idleTimer.current)clearTimeout(idleTimer.current);idleTimer.current=setTimeout(()=>setIdle(true),8000);},[]);
 useEffect(()=>{wake();return()=>{if(idleTimer.current)clearTimeout(idleTimer.current);};},[wake]);
 useEffect(()=>{const timer=setInterval(()=>tick(new Date()),1000);return()=>clearInterval(timer);},[]);
 useEffect(()=>{const update=()=>setOnline(navigator.onLine);window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};},[]);
 useEffect(()=>{if(page>=totalPages)setPage(totalPages-1);},[page,totalPages]);
 const next=useCallback(()=>{if(currentPage+1<totalPages)setPage(currentPage+1);else{setPage(0);setIndex(n=>(n+1)%Math.max(1,sections.length));}setCycle(n=>n+1);},[currentPage,totalPages,sections.length]);
 const previous=useCallback(()=>{if(currentPage>0)setPage(currentPage-1);else{setPage(0);setIndex(n=>(n+Math.max(1,sections.length)-1)%Math.max(1,sections.length));}setCycle(n=>n+1);},[currentPage,sections.length]);
 useEffect(()=>{if(paused||pending||!section)return;const timer=setTimeout(next,seconds*1000);return()=>clearTimeout(timer);},[seconds,paused,pending,next,section?.id,cycle]);
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(pending)return;if(e.target instanceof HTMLElement&&e.target.closest('input,select,textarea,button,a'))return;if(e.key==='ArrowRight'){e.preventDefault();next();wake();}else if(e.key==='ArrowLeft'){e.preventDefault();previous();wake();}else if(e.code==='Space'){e.preventDefault();setPaused(p=>!p);wake();}};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[next,previous,wake,pending]);
 const fullscreen=()=>{const promise=document.fullscreenElement?document.exitFullscreen():ref.current?.requestFullscreen();void promise?.catch(()=>toast('O navegador não permitiu tela cheia.',true));};
 const Icon=icons[section?.id||'summary']||Activity;
 const age=q.dataUpdatedAt?Math.max(0,Math.floor((clock.getTime()-q.dataUpdatedAt)/60000)):0;
 const failure=!online||!!q.error||age>=2;
 return <div className={'operational-tv'+(idle&&!paused?' is-idle':'')} ref={ref} onPointerMove={wake} onFocusCapture={wake} onKeyDown={wake}>
   <header className="operational-tv-header">
     <div className="operational-tv-brand">
       <img className="tv-brand-logo" src="/patrus-tv.svg" alt="Patrus Transportes" width="372" height="140"/>
       <div><h1>Torre de Controle</h1><p className="tv-brand-location"><MapPin aria-hidden="true"/>SSA · Salvador</p></div>
     </div>
     <div className="tv-header-status"><i className={failure?'is-warning':''}/><span>{failure?'Exibindo última consulta válida':'Monitoramento operacional'}</span></div>
     <div className="operational-tv-clock">
       <time dateTime={clock.toISOString()}>{clock.toLocaleTimeString('pt-BR',{timeZone:'America/Bahia'})}</time>
       <span>{clock.toLocaleDateString('pt-BR',{timeZone:'America/Bahia',weekday:'long',day:'2-digit',month:'long'})}</span>
     </div>
     <div className="operational-tv-controls tv-auto-controls">
       <Button variant="secondary" onClick={fullscreen} aria-label="Tela cheia" title="Tela cheia"><Maximize size={18}/></Button>
       {onLogout?<Button variant="secondary" onClick={onLogout}><LogOut size={18}/>Sair</Button>:<Link className="btn secondary" to={root+'dashboard'}>Voltar ao portal</Link>}
     </div>
   </header>
   {d?<>
     <div className="operational-tv-sources"><RadioTower size={16} aria-hidden="true"/><span>Benner <strong>{stamp(d.referenceAt)}</strong>{d.stale&&<b className="tv-source-warning">Base antiga</b>}</span><span>Apisul <strong>{stamp(d.lastSync)}</strong>{d.trackingStale&&<b className="tv-source-warning">Sem captura recente</b>}</span><span className="tv-consulted">Consulta <strong>{new Date(q.dataUpdatedAt).toLocaleTimeString('pt-BR',{timeZone:'America/Bahia'})}</strong></span>{failure&&<span className="tv-connection-warning" role="status"><WifiOff size={15}/>{!online?'Sem rede':q.error?'Reconectando':`Consulta há ${age} min`} · últimos dados preservados</span>}</div>
     <div className="operational-tv-kpis" aria-label="Indicadores da operação">{d.metrics.map((m,i)=>{const MetricIcon=metricIcons[i]||Activity;return <article key={m.key} data-metric={m.key} className={['overdue','today','tomorrow'].includes(m.key)?'is-deadline':m.key==='trip_transfer'?'is-transfer':''}><div><span>{m.label}</span><MetricIcon aria-hidden="true"/></div><strong key={m.value} className="tv-value">{number(m.value)}</strong><small>{m.unit}</small></article>;})}</div>
     <main className="operational-tv-panel" aria-label={section?.title}>
       <div className="operational-tv-panel-title"><div className="tv-panel-heading"><span className="tv-panel-icon"><Icon aria-hidden="true"/></span><div><span className="operational-tv-counter">Painel {active+1} de {sections.length}{d.includeDistributed?' · Inclui distribuídos para SSA':''}</span><h2>{section?.title}</h2><p>{section?.scope}</p></div></div><div className="tv-rotation-info"><strong>{totalPages>1?`Página ${currentPage+1} de ${totalPages}`:'Visão completa'}</strong><span>{paused?'Rotação pausada':seconds+' segundos por tela'}</span></div></div>
       <div ref={body} className="tv-panel-body"><i className="tv-row-measure"/><i className="tv-card-measure"/>{section&&<div className="tv-scene" key={section.id+':'+currentPage}><PanelContent onPending={user.role==='MONITOR'?undefined:setPending} d={d} section={section} page={currentPage} capacity={capacity}/></div>}</div>
       <div className="tv-cycle-track" aria-hidden="true"><i key={section?.id+':'+currentPage+':'+cycle+':'+paused} style={{animationDuration:seconds+'s',animationPlayState:paused||pending?'paused':'running'} as CSSProperties}/></div>
     </main>
     <footer className="operational-tv-footer"><div className="operational-tv-playback"><button aria-label="Painel anterior" onClick={previous}><ChevronLeft size={20}/></button><button aria-label={paused?'Retomar rotação':'Pausar rotação'} aria-pressed={paused} onClick={()=>{setPaused(v=>!v);setCycle(n=>n+1);}}>{paused?<Play size={18}/>:<Pause size={18}/>}</button><button aria-label="Próximo painel" onClick={next}><ChevronRight size={20}/></button></div><label className="tv-panel-picker">Painel em exibição<select value={active} onChange={e=>{setIndex(Number(e.target.value));setPage(0);setCycle(n=>n+1);}}>{sections.map((s,i)=><option key={s.id} value={i}>{s.title}</option>)}</select></label><nav className="tv-auto-controls" aria-label="Painéis de TV">{sections.map((s,i)=><button key={s.id} aria-current={active===i?'page':undefined} onClick={()=>{setIndex(i);setPage(0);setCycle(n=>n+1);}}>{s.title}</button>)}</nav><span className="tv-footer-unit">PATRUS <b>SSA</b></span></footer>
     {pending&&<PendingDocuments unload={pending} onClose={()=>setPending(null)}/>}
   </>:<div className="tv-starting" role="status">{q.error?<><WifiOff/><h2>Não foi possível consultar a operação</h2><p>A conexão será tentada novamente automaticamente.</p><Button onClick={()=>void q.refetch()}><RefreshCw size={18}/>Tentar novamente</Button></>:<><Activity className="tv-loading-icon"/><h2>Carregando a operação SSA</h2><p>Consultando os dados publicados no portal.</p></>}</div>}
 </div>;
}


