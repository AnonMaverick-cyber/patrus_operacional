import { Fragment,useState,type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Activity, AlertTriangle, ArrowRight, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Search, CheckCircle2, FileText, MapPin, Monitor, Package, RefreshCw, Truck, Warehouse } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { number } from '../api';
import { useMediaQuery } from '../layout/useMediaQuery';
import { Button } from '../ui';
import { Result, root, stamp, useRead, type Row } from './common';
import {ArrivalCell,FinalDistanceCell,LocationCell,statusIcons} from './TowerVisuals';
import {offsetDay,planningDays,shortDay,weekday} from './tower-dates';
import './dashboard-planning.css';
import './tower-table.css';
import './tower-location.css';
import { OfflineTrackingMap } from './OfflineTrackingMap';

const percent = new Intl.NumberFormat('pt-BR', {style:'percent',maximumFractionDigits:1});
const colors=['#E60035','#FF8500','#2563EB','#16A34A','#7C3AED','#64748B','#0891B2','#D97706','#475569'];
const stageLabels:Record<string,string>={arrived:'No pátio',assigned:'Doca atribuída',positioned:'Posicionada',unloading:'Em descarregamento',paused:'Pausada',finished:'Aguardando conferência',checking:'Em conferência',released:'Liberada'};
const metrics=[
  ['open','Documentos em aberto',FileText,'red'],['volumes','Total de volumes',Package,'orange'],
  ['cte','CT-es',FileText,'blue'],['rps','RPS',FileText,'blue'],
] as const;
function PanelTitle({icon:Icon,title,link}:{icon:typeof Activity;title:string;link?:string}) {
  return <div className="ct-panel-title"><h2><Icon size={17}/>{title}</h2>{link&&<Link to={link} aria-label={'Ver '+title}><ArrowRight size={16}/></Link>}</div>;
}
function StatusRanking({rows,total,unit,animate}:{rows:Row[];total:number;unit:string;animate:boolean}) {
  const [expanded,setExpanded]=useState(false);
  const slices=rows.map((row,index)=>({label:row.label||'Sem status',path:row.path,
    value:Number(row.value)||0,fill:colors[index%colors.length]}));
  const sorted=[...slices].sort((a,b)=>b.value-a.value);
  return <div className="status-ranking">
    <div className="status-composition">
    <div className="status-donut">
      {total>0&&<div className="status-donut-plot" aria-hidden="true"><ResponsiveContainer width="100%" height="100%">
        <PieChart accessibilityLayer={false}><Pie data={slices} dataKey="value" nameKey="label" innerRadius="74%" outerRadius="99%"
          startAngle={90} endAngle={-270} stroke="var(--surface)" cornerRadius={2}
          isAnimationActive={animate} animationBegin={0} animationDuration={640} animationEasing="ease-out"/></PieChart>
      </ResponsiveContainer></div>}
      <div className="status-donut-total" key={unit}><strong>{number(total)}</strong><small>{unit==='documents'?'documentos':'volumes'}</small></div>
    </div>
    <ul>{(expanded?sorted:sorted.slice(0,4)).map(row=>{
      const share=total?row.value/total:0;
      return <li key={row.label}><Link to={row.path}>
        <span className="status-key"><i style={{background:row.fill}}/>{row.label}</span><strong>{number(row.value)}</strong><small>{percent.format(share)}</small>
        <span className="status-track" aria-hidden="true"><i style={{width:share*100+'%',background:row.fill}}/></span>
      </Link></li>;
    })}</ul></div>
    {sorted.length>4&&<button type="button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'Mostrar menos':'Ver todos os status ('+number(rows.length)+')'}<ChevronDown size={14}/></button>}
  </div>;
}
function BranchLocations({rows,total}:{rows:Row[];total:number}) {
  const [expanded,setExpanded]=useState(false);
  const [term,setTerm]=useState('');
  const normalize=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim();
  const matches=rows.filter(row=>normalize(row.label||'Filial não informada').includes(normalize(term)));
  const visible=expanded?matches:rows.slice(0,4);
  const isSsa=(label:string)=>/(^SSA$|[-–—] *SSA$)/i.test(label);
  const inSsa=rows.reduce((sum,row)=>sum+(isSsa(row.label)?row.value:0),0);
  const outside=rows.reduce((sum,row)=>sum+(row.label!=null&&!isSsa(row.label)?row.value:0),0);
  return <section className="panel ct-location-chart">
    <PanelTitle icon={Warehouse} title="Localização dos documentos"/>
    <div className="ct-location-values">
      <Link to={root+'documentos?filter=ssa'}><strong>{number(inSsa)}</strong><span>Em SSA na base</span></Link>
      <Link to={root+'documentos?filter=otherBranch'}><strong>{number(outside)}</strong><span>Outras filiais</span></Link>
    </div>
    {rows.length>4&&<button type="button" className="ct-map-toggle" aria-expanded={expanded} onClick={()=>{setExpanded(!expanded);setTerm('');}}>
      <Search size={14}/>{expanded?'Recolher filiais':'Consultar todas as filiais'}<ChevronDown size={14}/>
    </button>}
    {expanded&&<input className="branch-search" type="search" aria-label="Buscar filial da posição" placeholder="Nome ou sigla da filial" value={term} onChange={event=>setTerm(event.target.value)}/>}
    <div className="ct-location-bars">{visible.map(row=><Link key={row.label??''} to={row.label?row.path:root+'armazem?'+new URLSearchParams({filter:'open',currentBranches:'[""]'})}>
      <span>{row.label||'Filial não informada'}</span><b>{number(row.value)}</b><progress aria-label={'Documentos · '+(row.label||'Filial não informada')} value={row.value} max={Math.max(1,total)}/>
    </Link>)}</div>
    {visible.length===0&&<p className="ct-location-note" role="status">{term?'Nenhuma filial corresponde à busca.':'Nenhuma filial na posição atual.'}</p>}
    <p className="ct-location-note">Filial informada na última posição Benner.</p>
    <Link className="ct-panel-footer" to={root+'armazem'}>Consultar presença física <ArrowRight size={14}/></Link>
  </section>;
}
function DashboardTripBoard({rows,statuses,days}:{rows:Row[];statuses:Row[];days:ReturnType<typeof planningDays>}){
  const [search,setSearch]=useState('');
  const term=search.trim().toLocaleLowerCase('pt-BR');
  const matches=rows.filter(row=>[row.trip,row.line,row.trailer1,row.trailer2,row.tractor]
    .some(value=>String(value??'').toLocaleLowerCase('pt-BR').includes(term)));
  const [page,setPage]=useState(1);
  const [expanded,setExpanded]=useState<string|null>(null);
  const size=6,pages=Math.max(1,Math.ceil(matches.length/size)),current=Math.min(page,pages);
  const offset=(current-1)*size;
  return <div className="fleet-register" role="region" aria-label="Viagens da operação">
    <div className="fleet-tools">
      <label><Search size={15} aria-hidden="true"/><input aria-label="Buscar viagem" type="search" placeholder="Viagem, linha ou placa" value={search} onChange={event=>{setSearch(event.target.value);setPage(1);setExpanded(null);}}/></label>
      <span role="status">{matches.length?number(offset+1)+'–'+number(Math.min(offset+size,matches.length)):'0'} de {number(matches.length)} viagens</span>
      {pages>1&&<div className="fleet-pages"><button aria-label="Página anterior de viagens" disabled={current===1} onClick={()=>setPage(current-1)}><ChevronLeft size={15}/></button><button aria-label="Próxima página de viagens" disabled={current===pages} onClick={()=>setPage(current+1)}><ChevronRight size={15}/></button></div>}
    </div>
    {matches.length===0?<p className="ct-empty">Nenhuma viagem corresponde à busca.</p>:<table className="fleet-ledger" aria-label="Documentos em aberto por viagem e vencimento">
      <thead><tr><th scope="col">Viagem / linha</th><th scope="col" className="fleet-position">Posição</th>
        {days.map(day=><th scope="col" key={day.date} className={day.offset>1?'fleet-monday':''}><span className="fleet-day-name">{day.label}</span><abbr className="fleet-day-short" title={day.label}>{day.offset>1?'Seg.':day.label==='Sexta-feira'?'Sex.':day.label==='Sábado'?'Sáb.':day.label==='Domingo'?'Dom.':day.label}</abbr><small>{shortDay(day.date)}</small></th>)}
      </tr></thead>
      <tbody>{matches.slice(offset,offset+size).map(row=>{
        const status=statuses.find(item=>item.key===row.statusKey);
        const position=status?.label||row.status||'Sem posição';
        const isExpanded=expanded===row.trip;
        const badge=<span className="fleet-state">{position}</span>;
        return <Fragment key={row.trip}><tr className="fleet-status-row" style={{'--fleet-color':status?.color||'var(--muted)'} as CSSProperties}>
          <th scope="row"><div className="fleet-trip-id"><button aria-label={(isExpanded?'Recolher':'Ver')+' detalhes da viagem '+row.trip} aria-expanded={isExpanded} onClick={()=>setExpanded(isExpanded?null:row.trip)}><ChevronDown size={14}/></button>
            <div><Link to={root+'viagens/'+encodeURIComponent(row.trip)}>{row.trip}</Link><small>{row.line||'Linha não informada'}</small><small className="fleet-mobile-position">{badge} <span className={'ct-priority '+row.priority}>{row.priority}</span></small></div></div></th>
          <td className="fleet-position">{badge}<span className={'ct-priority '+row.priority}>{row.priority}</span></td>
          {days.map(({date,label,offset:dayOffset})=>{
            const count=row.byDate?.[date]?.docs||0;
            return <td key={date} className={dayOffset>1?'fleet-monday':''}><Link className={count?'has-docs':''} aria-label={label+' '+shortDay(date)+' · viagem '+row.trip} to={root+'documentos?'+new URLSearchParams({trip:row.trip,filter:'open',dueDate:date})}>{number(count)}<span className="fleet-unit"> docs.</span></Link></td>;
          })}
        </tr>{isExpanded&&<tr><td colSpan={days.length+2}><dl className="fleet-more">
          <div><dt>Prioridade</dt><dd>{row.priority||'—'}</dd></div>
          <div><dt>Carreta / cavalo</dt><dd>{[row.trailer1,row.trailer2,row.tractor].filter(Boolean).join(' / ')||'—'}</dd></div>
          <div><dt>Volumes</dt><dd>{number(row.volumes)}</dd></div>
          <div><dt>Documentos</dt><dd><Link to={root+'documentos?trip='+encodeURIComponent(row.trip)}>{number(row.docs)}</Link></dd></div>
          <div><dt>Localização</dt><dd><LocationCell row={row}/></dd></div>
          <div><dt>Previsão</dt><dd><ArrivalCell row={row}/></dd></div>
          {row.statusKey==='transfer'&&<div><dt>Km até SSA</dt><dd><FinalDistanceCell row={row}/></dd></div>}
          {row.reconciliationLabel&&<div><dt>Conciliação</dt><dd>{row.reconciliationLabel}</dd></div>}
        </dl></td></tr>}</Fragment>;
      })}</tbody>
    </table>}
  </div>;
}
const trackingScopes: Record<string, string> = {
  destination: 'Destino final',
  next_stop: 'Próxima parada',
  unknown: 'Destino a confirmar',
};

function TrackedTrip({row}: {row: Row}) {
  const trailers = [row.trailer, row.trailer2].filter(Boolean).join(' / ');
  const distance = row.distanceKm == null ? 'Indisponível' : `${number(row.distanceKm)} km`;
  const distanceScope = trackingScopes[row.distanceScope] || trackingScopes.unknown;
  const etaScope = trackingScopes[row.etaScope] || trackingScopes.unknown;

  return (
    <li className="ct-tracked-trip">
      <Link className="ct-tracked-trip-link" to={root+'apisul?q='+encodeURIComponent(row.trip)}>
        <Truck size={17} aria-hidden="true"/>
        <strong>{row.tractor || row.trip}</strong>
        <ArrowRight size={15} aria-hidden="true"/>
      </Link>
      <dl className="ct-tracked-fields">
        {row.tractor && <div><dt>Viagem</dt><dd>{row.trip}</dd></div>}
        {trailers && <div><dt>Carretas</dt><dd>{trailers}</dd></div>}
        {row.driver && <div><dt>Motorista</dt><dd>{row.driver}</dd></div>}
        {row.status && <div><dt>Status</dt><dd>{row.status}</dd></div>}
        <div><dt>Origem</dt><dd>{row.origin || 'Não informada'}</dd></div>
        <div><dt>Destino</dt><dd>{row.destination || 'Não informado'}</dd></div>
        <div className="ct-tracked-wide"><dt>Localização atual</dt><dd>{row.location || 'Não informada'}</dd></div>
        {row.nextStop && <div className="ct-tracked-wide"><dt>Próxima parada</dt><dd>{row.nextStop}</dd></div>}
        <div><dt>Distância restante</dt><dd>{distance}{row.distanceKm != null && <small>{distanceScope}</small>}</dd></div>
        <div><dt>Previsão de chegada</dt><dd>{row.eta ? stamp(row.eta) : 'Indisponível'}{row.eta && <small>{etaScope}</small>}</dd></div>
        <div><dt>Última posição GPS</dt><dd>{row.observedAt ? stamp(row.observedAt) : 'Não informada'}</dd></div>
        {row.departedAt && <div><dt>Saída</dt><dd>{stamp(row.departedAt)}</dd></div>}
        {row.progress != null && <div><dt>Progresso informado</dt><dd>{number(row.progress)}%</dd></div>}
        {row.latitude != null && row.longitude != null && <div><dt>Coordenadas</dt><dd>{row.latitude}, {row.longitude}</dd></div>}
        {row.linkedTrip && <div><dt>Viagem vinculada</dt><dd><Link to={root+'viagens/'+encodeURIComponent(row.linkedTrip)}>{row.linkedTrip}</Link></dd></div>}
        {!!row.alerts?.length && <div className="ct-tracked-wide ct-tracked-alerts"><dt>Alertas</dt><dd>{row.alerts.join(' · ')}</dd></div>}
      </dl>
    </li>
  );
}

function TrackingOverview({q, page, setPage}: {
  q: ReturnType<typeof useRead<Row>>;
  page: number;
  setPage: (page: number) => void;
}) {
  const [showMap, setShowMap] = useState(false);
  return (
    <section className="panel ct-tracking">
      <PanelTitle icon={MapPin} title="Rastreamento Apisul"/>
      <Result q={q}>{d=><>
        {d.apisul?.stale&&<p className="ssa-source stale ct-tracking-source" role="status">{d.apisul.label}{d.apisulLast&&' · Última captura válida: '+stamp(d.apisulLast)}</p>}
        {d.rows.length > 0 && <div className="ct-tracking-toolbar">
          <h3>{number(d.rows.length)} {d.rows.length === 1 ? 'viagem rastreada' : 'viagens rastreadas'}{(d.hasMore || page > 1) && ` · Página ${page}`}</h3>
          <button type="button" className="ct-map-toggle" aria-expanded={showMap} onClick={()=>setShowMap(!showMap)}><MapPin size={15}/>{showMap?'Recolher mapa':'Ver mapa das posições'}<ChevronDown size={14}/></button>
        </div>}
        {(d.hasMore || page > 1) && <div className="ct-tracking-pages">
          <Button type="button" variant="secondary" disabled={page === 1} onClick={()=>setPage(page - 1)}>Viagens anteriores</Button>
          <Button type="button" variant="secondary" disabled={!d.hasMore} onClick={()=>setPage(page + 1)}>Próximas viagens</Button>
        </div>}
        {showMap&&<OfflineTrackingMap rows={d.rows} source={d.last?.source} capturedAt={d.last?.capturedAt}/>}
        {d.rows.length ? (
          <ul className="ct-tracked-list" aria-label="Viagens rastreadas">
            {d.rows.map((row: Row)=><TrackedTrip key={row.id ?? row.trip} row={row}/>)}
          </ul>
        ) : <p className="ct-tracking-empty">Nenhuma viagem rastreada nesta consulta.</p>}
        <Link className="ct-panel-footer ct-tracking-footer" to={root+'apisul'}>Abrir rastreamento <ArrowRight size={14} aria-hidden="true"/></Link>
      </>}</Result>
    </section>
  );
}
export function ControlDashboard() {
  const animate=useMediaQuery('(prefers-reduced-motion: no-preference)');
  const q=useRead('dashboard'),yard=useRead('yard',true,15000);
  const [unit,setUnit]=useState<'documents'|'volumes'>('documents');
  const navigate=useNavigate();
  const [trackingPage, setTrackingPage] = useState(1);
  const tracking=useRead<Row>(trackingPage === 1 ? 'tracking' : `tracking?page=${trackingPage}`);
  return <div className="ct-dashboard">
    <div className="ct-dashboard-heading"><div><h1>Central de Inteligência Operacional</h1><p>{q.dataUpdatedAt?'Consulta atualizada em '+stamp(new Date(q.dataUpdatedAt).toISOString())+' · Salvador':'Carregando a operação de Salvador…'}</p></div><div className="ct-heading-actions"><Button variant="secondary" busy={q.isFetching||yard.isFetching||tracking.isFetching} onClick={()=>{void q.refetch();void yard.refetch();void tracking.refetch();}}><RefreshCw size={14}/>Atualizar</Button><Link className="btn secondary" to={root+'torre'}><Truck size={15}/>Abrir torre</Link><Link className="btn secondary" to={root+'tv'}><Monitor size={15}/>Tela de TV</Link></div></div>
    <Result q={q}>{d=>{
      const get=(key:string)=>d.metrics.find((m:Row)=>m.key===key)||{value:0,path:root+'documentos'};
      const status=(d.charts.find((c:Row)=>c.title==='Volumes por status')?.rows||[]).map((r:Row)=>({...r,value:r[unit]}));
      const locations=d.charts.find((c:Row)=>c.title==='Mercadorias por filial atual')?.rows||[];
      const deadlineRows=d.charts.find((c:Row)=>c.title==='Documentos por prazo')?.rows||[];
      const deadlineLabels=['Vencidos','Hoje','Amanhã',...Array.from({length:6},(_,i)=>'D+'+(i+2)),'Após o horizonte','Sem prazo'];
      const deadlines=deadlineLabels.map((bucket,index)=>{
        const date=index>=1&&index<=8?offsetDay(d.day,index-1):'';
        const label=date?['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'][weekday(date)]+' '+shortDay(date):bucket;
        const query:Record<string,string>=date?{dueDate:date}:{bucket:index===0?'overdue':bucket==='Sem prazo'?'none':'other'};
        return {date,label,value:deadlineRows.find((row:Row)=>row.label===bucket)?.value||0,
          path:root+'documentos?filter=open&'+new URLSearchParams(query),
          fill:index===0?'#ac1f3f':index===1?'#be5c18':'#4882b8'};
      });
      const days=planningDays(d.day);
      const daily=days.map(({offset,date,label})=>({
        label,date,value:offset===0?get('today').value:offset===1?get('tomorrow').value:deadlines.find(row=>row.date===date)?.value||0,
        path:root+'documentos?'+new URLSearchParams({filter:'open',dueDate:date}),
      }));
      const statusTotal=status.reduce((sum:number,r:Row)=>sum+Number(r.value||0),0);
      const fleet=d.fleet?.items||[];
      const fleetStages=(d.fleet?.statusSummary||[]).filter((stage:Row)=>stage.count>0);
      return <>
        <div className={'ct-freshness '+(d.stale?'warning':'')}><Activity size={14} aria-hidden="true"/><span>Referência Benner <b>{stamp(d.referenceAt)}</b></span><span>Captura Apisul <b>{stamp(d.lastSync)}</b></span>{d.stale&&<strong>Base Benner desatualizada</strong>}</div>
        <div className="dispatch-summary">
        <section className="dashboard-planning" aria-label="Planejamento de prazos">
          <div className="dashboard-planning-head"><h2><CalendarDays size={18} aria-hidden="true"/> Vencimentos da operação</h2><span>Documentos em aberto · prazo atualizado</span></div>
          <div className="dashboard-planning-days">{[
            {label:'Vencidos',date:'',value:get('overdue').value,path:get('overdue').path},
            ...daily,
            {label:'Sem prazo',date:'',value:get('noDeadline').value,path:get('noDeadline').path},
          ].map(({label,date,value,path})=><Link className={'dashboard-day'+(label==='Vencidos'&&value>0?' has-overdue':label==='Segunda-feira'?' is-monday':'')} key={label} to={path}>
            <span>{label}{date&&<small>{shortDay(date)}</small>}</span><strong>{number(value)}</strong><ArrowRight size={15} aria-hidden="true"/>
          </Link>)}</div>
        </section>
        <div className="ct-kpis">{metrics.map(([key,label,Icon,color])=><Link key={key} to={get(key).path} className={'panel ct-kpi '+color} title={label+' · '+get(key).unit+' · Referência '+stamp(d.referenceAt)}><span className="ct-kpi-icon"><Icon size={23}/></span><div><span>{label}</span><strong>{number(get(key).value)}</strong><small>{get(key).unit}</small></div></Link>)}</div>
        </div>
        <div className="dispatch-journeys">
          <section className="panel ct-trip-panel"><div className="fleet-heading"><h2><Truck size={20} aria-hidden="true"/>Torre de Controle de Viagens</h2><Link to={root+'torre'}>Abrir torre <ArrowRight size={15} aria-hidden="true"/></Link></div>
            {fleetStages.length>0&&<div className="fleet-distribution" role="img" aria-label={'Viagens por etapa. '+fleetStages.map((stage:Row)=>stage.label+' '+number(stage.count)).join(', ')}>
              {fleetStages.map((stage:Row)=><span key={stage.key} title={stage.label+' · '+number(stage.count)} style={{flexGrow:stage.count,background:stage.color}}/>)}
            </div>}
            <div className="fleet-counts">{(d.fleet?.statusOptions||[]).filter((s:Row)=>(d.fleet?.counts?.[s.key]||0)>0).map((s:Row)=>{const Icon=statusIcons[s.icon]||statusIcons.FileText;return <Link className="fleet-count" style={{'--status-color':s.color} as CSSProperties} to={root+'torre?'+(s.key==='all'?'':s.key==='critical'?'critical=true':'statuses='+encodeURIComponent(s.key))} key={s.key}><Icon size={16}/><span>{s.label}<strong>{number(d.fleet?.counts?.[s.key]||0)}</strong></span></Link>})}</div>
            {d.fleet?.tableItems?.length ? <DashboardTripBoard rows={d.fleet.tableItems} statuses={d.fleet.statusOptions} days={days}/> : <div className="ct-empty"><Truck size={26}/><span>Nenhuma viagem na base publicada.</span><Link to={root+'importacoes'}>Atualizar base operacional</Link></div>}
          </section>
          <TrackingOverview q={tracking} page={trackingPage} setPage={setTrackingPage}/>
        <div className="dispatch-support">
          <section className="panel"><PanelTitle icon={AlertTriangle} title="Fila de prioridades" link={root+'prioridades'}/>{fleet.filter((r:Row)=>['P0','P1','P2'].includes(r.priority)).slice(0,5).map((r:Row)=><Link className="ct-priority-row" key={r.trip} to={root+'viagens/'+encodeURIComponent(r.trip)}><b className={'ct-priority '+r.priority}>{r.priority}</b><strong>{r.trip}</strong><span>{r.reasons?.join(' · ')}</span><ArrowRight size={14}/></Link>)}{!fleet.some((r:Row)=>['P0','P1','P2'].includes(r.priority))&&<div className="ct-empty">Nenhuma prioridade calculada na base atual.</div>}</section>
          <section className="panel ct-docks"><PanelTitle icon={Warehouse} title="Docas · operação ao vivo" link={root+'docas'}/><Result q={yard}>{y=><>{y.docks.length?y.docks.slice(0,6).map((dock:Row)=>{const s=y.sessions.find((s:Row)=>s.trip===dock.trip);return <Link className={'ct-dock '+(dock.operation||dock.status)} key={dock.id} to={root+'docas'}><Truck size={23}/><div><strong>{dock.name}</strong><span>{dock.trip?dock.trip+' · '+(stageLabels[dock.operation]||dock.operation):dock.status==='available'?'Disponível':dock.status==='blocked'?'Bloqueada':'Indisponível'}</span>{s&&<><progress value={s.confirmed} max={Math.max(1,s.expected)}/><small>{number(s.confirmed)} de {number(s.expected)} volumes</small></>}</div>{!dock.trip&&dock.status==='available'&&<CheckCircle2 size={19}/>}</Link>}):<div className="ct-empty"><Warehouse size={24}/><span>Nenhuma doca cadastrada.</span><Link to={root+'docas'}>Gerenciar docas</Link></div>}</>}</Result></section>
        <section className="panel"><PanelTitle icon={CalendarDays} title="Agendamentos" link={root+'agendamentos'}/><div className="ct-mini-metrics">{[['scheduling','A conferir'],['appointments','Confirmados'],['v_scheduled','Volumes agendados']].map(([k,l])=><Link to={get(k).path} key={k}><strong>{number(get(k).value)}</strong><span>{l}</span></Link>)}</div></section>
        <section className="panel"><PanelTitle icon={AlertTriangle} title="Alertas e pendências" link={root+'prioridades'}/><div className="ct-alerts">{[['overdue','documentos vencidos'],['noDeadline','documentos sem prazo'],['changed','previsões alteradas']].map(([k,l])=><Link to={get(k).path} key={k} className={get(k).value===0?'ct-alert-zero':undefined}><AlertTriangle size={15}/><strong>{number(get(k).value)}</strong><span>{l}</span><ArrowRight size={13}/></Link>)}</div></section>
        <div className="ct-chart-grid">
          <section className="panel ct-status-chart"><PanelTitle icon={Activity} title={unit==='documents'?'Documentos por status':'Volumes por status'}/><div className="ct-segment" data-unit={unit}><button aria-pressed={unit==='documents'} onClick={()=>setUnit('documents')}>Documentos</button><button aria-pressed={unit==='volumes'} onClick={()=>setUnit('volumes')}>Volumes</button></div>
            {status.length?<StatusRanking rows={status} total={statusTotal} unit={unit} animate={animate}/>:<div className="ct-empty"><FileText size={25}/><span>Importe a base Benner para visualizar os status.</span><Link to={root+'importacoes'}>Importar base</Link></div>}
          </section>
          <BranchLocations rows={locations} total={get('open').value}/>
          <section className="panel ct-deadline-chart"><PanelTitle icon={CalendarDays} title="Distribuição de vencimentos"/><small>Prazo atualizado · documentos em aberto</small>{deadlineRows.length?<><ResponsiveContainer width="100%" height={165}><BarChart data={deadlines} margin={{top:10,right:12,left:-14,bottom:0}}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)"/><XAxis dataKey="label" tick={{fontSize:12,fill:'var(--muted)'}} minTickGap={6} height={36} tickLine={false} tickFormatter={s=>String(s).replace(/^\S+ (\d\d\/\d\d)$/,'$1').replace('Após o horizonte','Após D+7').replace('Vencidos','Venc.').replace('Sem prazo','S/prazo')}/><YAxis tick={{fontSize:12,fill:'var(--muted)'}}/><Tooltip formatter={v=>number(Number(v))} contentStyle={{background:'var(--surface)',borderColor:'var(--border)',color:'var(--text)'}}/><Bar dataKey="value" isAnimationActive={animate} animationBegin={0} animationDuration={520} animationEasing="ease-out" radius={[4,4,0,0]} onClick={r=>navigate(r.path||root+'documentos')}/></BarChart></ResponsiveContainer><details className="ct-deadline-values"><summary>Consultar valores por prazo</summary><ul>{deadlines.map(item=><li key={item.label}><Link to={item.path}><span>{item.label}</span><strong>{number(item.value)}</strong></Link></li>)}</ul></details></>:<div className="ct-empty">Sem documentos na base publicada.</div>}</section>
        </div>
        </div>
        </div>
      </>;
    }}</Result>
  </div>;
}
