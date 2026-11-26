import { useState,type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Activity, AlertTriangle, ArrowRight, CalendarDays, CheckCircle2, Clock3, FileText, MapPin, Monitor, Package, RefreshCw, Truck, Warehouse } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { number } from '../api';
import { Button } from '../ui';
import { Result, root, stamp, useRead, type Row } from './common';
import {ArrivalCell,FinalDistanceCell,LocationCell,StatusBadge,statusIcons} from './TowerVisuals';
import './tower-table.css';
import './tower-location.css';
import { OfflineTrackingMap } from './OfflineTrackingMap';

const colors=['#E60035','#FF8500','#2563EB','#16A34A','#7C3AED','#64748B','#0891B2','#D97706','#475569'];
const stageLabels:Record<string,string>={arrived:'No pátio',assigned:'Doca atribuída',positioned:'Posicionada',unloading:'Em descarregamento',paused:'Pausada',finished:'Aguardando conferência',checking:'Em conferência',released:'Liberada'};
const metrics=[
  ['open','Documentos em aberto',FileText,'red'],['volumes','Total de volumes',Package,'orange'],
  ['cte','CT-es',FileText,'blue'],['rps','RPS',FileText,'blue'],
  ['overdue','Vencidos',AlertTriangle,'red'],['today','Vencem hoje',CalendarDays,'red'],
  ['tomorrow','Vencem amanhã',CalendarDays,'red'],['noDeadline','Sem prazo',Clock3,'muted'],
] as const;
function PanelTitle({icon:Icon,title,link}:{icon:typeof Activity;title:string;link?:string}) {
  return <div className="ct-panel-title"><h2><Icon size={17}/>{title}</h2>{link&&<Link to={link} aria-label={'Ver '+title}><ArrowRight size={16}/></Link>}</div>;
}
const tripHeaders=['Prioridade','Status','Viagem / linha','Carreta / cavalo','Km até SSA','Volumes','Documentos','Hoje','Amanhã','Previsão','Localização'];

function DashboardTripTable({rows,statuses}:{rows:Row[];statuses:Row[]}){
  const groups=new Map<string,Row[]>();
  for(const row of rows){
    const group=groups.get(row.statusKey);
    if(group)group.push(row);else groups.set(row.statusKey,[row]);
  }
  return <div className="table-scroll ct-trip-scroll" tabIndex={0} role="region" aria-label="Viagens da operação">
    <table className="ct-trip-table">
      <thead><tr>{tripHeaders.map(label=><th scope="col" className={label==='Amanhã'?'tomorrow':''} key={label}>{label}</th>)}</tr></thead>
      {[...groups].map(([status,group])=><tbody key={status}>
        <tr className="ct-trip-group"><th scope="rowgroup" colSpan={tripHeaders.length}>
          {statuses.find(item=>item.key===status)?.label||group[0].status} · {group.length} {group.length===1?'viagem':'viagens'}
        </th></tr>
        {group.map(row=><tr key={row.trip}>
          <td><span className={'ct-priority '+row.priority}>{row.priority}</span></td>
          <td><StatusBadge row={row}/></td>
          <td><Link to={root+'viagens/'+encodeURIComponent(row.trip)}><strong>{row.trip}</strong><small>{row.line||'Linha não informada'}</small></Link></td>
          <td><strong>{row.trailer1||'—'}</strong>{row.trailer2&&<small>{row.trailer2}</small>}<small>{row.tractor||'—'}</small></td>
          <td className="ct-trip-distance"><FinalDistanceCell row={row}/></td>
          <td>{number(row.volumes)}</td>
          <td><Link to={root+'documentos?trip='+encodeURIComponent(row.trip)}>{number(row.docs)}</Link></td>
          <td>{number(row.buckets?.d0?.docs||0)}</td>
          <td className="tomorrow"><Link to={root+'documentos?'+new URLSearchParams({trip:row.trip,bucket:'d1'})}>{number(row.buckets?.d1?.docs||0)}</Link></td>
          <td><ArrivalCell row={row}/></td>
          <td><LocationCell row={row}/></td>
        </tr>)}
      </tbody>)}
    </table>
  </div>;
}
function TrackingOverview() {
  const q=useRead('tracking');
  return (
    <section className="panel ct-tracking">
      <PanelTitle icon={MapPin} title="Rastreamento Apisul"/>
      <Result q={q}>{d=><>
        {d.apisul?.stale&&<p className="ssa-source stale ct-tracking-source" role="status">{d.apisul.label}{d.apisulLast&&' · Última captura válida: '+stamp(d.apisulLast)}</p>}
        <OfflineTrackingMap rows={d.rows} source={d.last?.source} capturedAt={d.last?.capturedAt}/>
        {!!d.rows.length&&<div className="ct-arrivals">
          <h3>Viagens rastreadas</h3>
          {d.rows.slice(0,3).map((r:Row)=>(
            <Link key={r.id} className="ct-arrival" to={root+'apisul?q='+encodeURIComponent(r.trip)}>
              <span className="ct-truck-icon"><Truck size={16} aria-hidden="true"/></span>
              <div className="ct-arrival-description">
                <strong>{r.tractor||r.trip}</strong>
                <span>{r.origin||'Origem não informada'} → SSA</span>
                <span>{r.location||'Localização não informada'}</span>
              </div>
              <ArrowRight className="ct-arrival-arrow" size={14} aria-hidden="true"/>
              <div className="ct-arrival-metrics">
                {r.distanceKm!=null&&<div><b>{number(r.distanceKm)} km</b><small>{r.distanceScope==='destination'?'Até o destino':r.distanceScope==='next_stop'?'Até a próxima parada':'Destino a confirmar'}</small></div>}
                <div><b>{r.eta?stamp(r.eta):'Previsão indisponível'}</b>{r.eta&&<small>{r.etaScope==='destination'?'Previsão no destino':r.etaScope==='next_stop'?'Previsão na próxima parada':'Destino da previsão a confirmar'}</small>}</div>
              </div>
            </Link>
          ))}
        </div>}
        <Link className="ct-panel-footer ct-tracking-footer" to={root+'apisul'}>Abrir rastreamento <ArrowRight size={14} aria-hidden="true"/></Link>
      </>}</Result>
    </section>
  );
}
export function ControlDashboard() {
  const q=useRead('dashboard'),yard=useRead('yard',true,15000);
  const [unit,setUnit]=useState<'documents'|'volumes'>('documents');
  const navigate=useNavigate();
  return <div className="ct-dashboard">
    <div className="ct-dashboard-heading"><div><span className="ct-overline">PATRUS CONTROL TOWER · SSA</span><h1>Central de Inteligência Operacional</h1><p>Visão integrada de viagens, mercadorias e prazos de Salvador.</p></div><div className="ct-heading-actions"><Button variant="secondary" busy={q.isFetching} onClick={()=>{void q.refetch();void yard.refetch();}}><RefreshCw size={14}/>Atualizar</Button><Link className="btn secondary" to={root+'tv'}><Monitor size={15}/>Tela de TV</Link></div></div>
    <Result q={q}>{d=>{
      const get=(key:string)=>d.metrics.find((m:Row)=>m.key===key)||{value:0,path:root+'documentos'};
      const status=(d.charts.find((c:Row)=>c.title==='Volumes por status')?.rows||[]).map((r:Row,i:number)=>({...r,value:r[unit],fill:colors[i%colors.length]}));
      const locations=d.charts.find((c:Row)=>c.title==='Mercadorias por filial atual')?.rows||[];
      const deadlineRows=d.charts.find((c:Row)=>c.title==='Documentos por prazo')?.rows||[];
      const deadlineLabels=['Vencidos','Hoje','Amanhã',...Array.from({length:6},(_,i)=>'D+'+(i+2)),'Após o horizonte','Sem prazo'];
      const deadlines=deadlineLabels.map((label,index)=>({...deadlineRows.find((r:Row)=>r.label===label),label,value:deadlineRows.find((r:Row)=>r.label===label)?.value||0,path:root+'documentos?filter=open&bucket='+(['overdue','d0','d1','d2','d3','d4','d5','d6','d7','other','none'][index]),fill:['Amanhã','Vencidos','Hoje'].includes(label)?'#E60035':index%2?'#60A5FA':'#94A3B8'}));
      const statusTotal=status.reduce((sum:number,r:Row)=>sum+Number(r.value||0),0);
      const fleet=d.fleet?.items||[];
      return <>
        <div className={'ct-freshness '+(d.stale?'warning':'')}><Activity size={14} aria-hidden="true"/><span>Referência Benner <b>{stamp(d.referenceAt)}</b></span><span>Captura Apisul <b>{stamp(d.lastSync)}</b></span>{d.stale&&<strong>Base Benner desatualizada</strong>}</div>
        <div className="ct-kpis">{metrics.map(([key,label,Icon,color])=><Link key={key} to={get(key).path} className={'panel ct-kpi '+color} title={label+' · '+get(key).unit+' · Referência '+stamp(d.referenceAt)}><span className="ct-kpi-icon"><Icon size={23}/></span><div><span>{label}</span><strong>{number(get(key).value)}</strong><small>{get(key).unit}</small></div></Link>)}</div>
        <div className="ct-main-grid"><div className="ct-left">
          <div className="ct-chart-grid">
            <section className="panel ct-status-chart"><PanelTitle icon={Activity} title={unit==='documents'?'Documentos por status':'Volumes por status'}/><div className="ct-segment"><button aria-pressed={unit==='documents'} onClick={()=>setUnit('documents')}>Documentos</button><button aria-pressed={unit==='volumes'} onClick={()=>setUnit('volumes')}>Volumes</button></div>
              {status.length?<div className="ct-donut-content"><div className="ct-donut"><ResponsiveContainer width="100%" height={185}><PieChart><Pie data={status} dataKey="value" nameKey="label" innerRadius="66%" outerRadius="90%" paddingAngle={2} onClick={r=>{const path=(r.payload as Row|undefined)?.path;if(path)void navigate(path);}}/><Tooltip formatter={value=>number(Number(value))}/></PieChart></ResponsiveContainer><div className="ct-donut-label"><b>{number(unit==='documents'?get('open').value:get('volumes').value)}</b><small>{unit==='documents'?'documentos':'volumes'}</small></div></div><div className="ct-chart-legend">{status.map((r:Row,i:number)=><Link key={r.label} to={r.path}><i style={{background:colors[i%colors.length]}}/><span>{r.label}</span><b>{number(r.value)}<small>{statusTotal?new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1}).format(100*r.value/statusTotal):0}%</small></b></Link>)}</div></div>:<div className="ct-empty"><FileText size={25}/><span>Importe a base Benner para visualizar os status.</span><Link to={root+'importacoes'}>Importar base</Link></div>}
            </section>
            <section className="panel ct-location-chart"><PanelTitle icon={Warehouse} title="Localização dos documentos"/><div className="ct-location-values"><Link to={root+'documentos?filter=ssa'}><strong>{number(locations.filter((r:Row)=>/(^SSA$|[-–—] *SSA$)/i.test(r.label)).reduce((n:number,r:Row)=>n+r.value,0))}</strong><span>Em SSA na base</span></Link><Link to={root+'documentos?filter=otherBranch'}><strong>{number(locations.filter((r:Row)=>!/(^SSA$|[-–—] *SSA$)/i.test(r.label)).reduce((n:number,r:Row)=>n+r.value,0))}</strong><span>Outras filiais</span></Link></div><div className="ct-location-bars">{locations.slice(0,4).map((r:Row,i:number)=><Link to={r.path} key={r.label}><span>{r.label||'Não informada'}</span><b>{number(r.value)}</b><progress value={r.value} max={Math.max(1,get('open').value)} style={{accentColor:colors[i%colors.length]}}/></Link>)}</div><p className="ct-location-note">Filial atual é informação da base; não confirma presença física.</p><Link className="ct-panel-footer" to={root+'armazem'}>Consultar presença física <ArrowRight size={14}/></Link></section>
            <section className="panel ct-deadline-chart"><PanelTitle icon={CalendarDays} title="Distribuição de vencimentos"/><small>Prazo atualizado · documentos em aberto</small>{deadlineRows.length?<ResponsiveContainer width="100%" height={250}><BarChart data={deadlines} margin={{top:20,right:12,left:-10,bottom:4}}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)"/><XAxis dataKey="label" tick={{fontSize:12,fill:'var(--muted)'}} interval={0} angle={-35} textAnchor="end" height={68} tickFormatter={s=>String(s).replace('Vencidos','Venc.').replace('Sem prazo','S/prazo')}/><YAxis tick={{fontSize:12,fill:'var(--muted)'}}/><Tooltip formatter={v=>number(Number(v))} contentStyle={{background:'var(--surface)',borderColor:'var(--border)',color:'var(--text)'}}/><Bar dataKey="value" radius={[4,4,0,0]} onClick={r=>navigate(r.path||root+'documentos')}/></BarChart></ResponsiveContainer>:<div className="ct-empty">Sem documentos na base publicada.</div>}</section>
          </div>
          <section className="panel ct-trip-panel"><PanelTitle icon={Truck} title="Torre de Controle de Viagens" link={root+'torre'}/><div className="tower-indicators">{(d.fleet?.statusOptions||[]).filter((s:Row)=>(d.fleet?.counts?.[s.key]||0)>0).map((s:Row)=>{const Icon=statusIcons[s.icon]||statusIcons.FileText;return <Link className="tower-indicator" style={{'--status-color':s.color} as CSSProperties} to={root+'torre?'+(s.key==='all'?'':s.key==='critical'?'critical=true':'statuses='+encodeURIComponent(s.key))} key={s.key}><Icon size={16}/><span>{s.label}<strong>{number(d.fleet?.counts?.[s.key]||0)}</strong></span></Link>})}</div>
            {d.fleet?.tableItems?.length ? <DashboardTripTable rows={d.fleet.tableItems} statuses={d.fleet.statusOptions}/> : <div className="ct-empty"><Truck size={26}/><span>Nenhuma viagem na base publicada.</span><Link to={root+'importacoes'}>Atualizar base operacional</Link></div>}
          </section>
        </div><aside className="ct-right"><TrackingOverview/><section className="panel ct-docks"><PanelTitle icon={Warehouse} title="Docas · operação ao vivo" link={root+'docas'}/><Result q={yard}>{y=><>{y.docks.length?y.docks.slice(0,6).map((dock:Row)=>{const s=y.sessions.find((s:Row)=>s.trip===dock.trip);return <Link className={'ct-dock '+(dock.operation||dock.status)} key={dock.id} to={root+'docas'}><Truck size={23}/><div><strong>{dock.name}</strong><span>{dock.trip?dock.trip+' · '+(stageLabels[dock.operation]||dock.operation):dock.status==='available'?'Disponível':dock.status==='blocked'?'Bloqueada':'Indisponível'}</span>{s&&<><progress value={s.confirmed} max={Math.max(1,s.expected)}/><small>{number(s.confirmed)} de {number(s.expected)} volumes</small></>}</div>{!dock.trip&&dock.status==='available'&&<CheckCircle2 size={19}/>}</Link>}):<div className="ct-empty"><Warehouse size={24}/><span>Nenhuma doca cadastrada.</span><Link to={root+'docas'}>Gerenciar docas</Link></div>}</>}</Result></section></aside></div>
        <div className="ct-bottom-grid"><section className="panel"><PanelTitle icon={AlertTriangle} title="Fila de prioridades" link={root+'prioridades'}/>{fleet.filter((r:Row)=>['P0','P1','P2'].includes(r.priority)).slice(0,5).map((r:Row)=><Link className="ct-priority-row" key={r.trip} to={root+'viagens/'+encodeURIComponent(r.trip)}><b className={'ct-priority '+r.priority}>{r.priority}</b><strong>{r.trip}</strong><span>{r.reasons?.join(' · ')}</span><ArrowRight size={14}/></Link>)}{!fleet.some((r:Row)=>['P0','P1','P2'].includes(r.priority))&&<div className="ct-empty">Nenhuma prioridade calculada na base atual.</div>}</section>
        <section className="panel"><PanelTitle icon={CalendarDays} title="Agendamentos" link={root+'agendamentos'}/><div className="ct-mini-metrics">{[['scheduling','A conferir'],['appointments','Confirmados'],['v_scheduled','Volumes agendados']].map(([k,l])=><Link to={get(k).path} key={k}><strong>{number(get(k).value)}</strong><span>{l}</span></Link>)}</div></section>
        <section className="panel"><PanelTitle icon={AlertTriangle} title="Alertas e pendências" link={root+'prioridades'}/><div className="ct-alerts">{[['overdue','documentos vencidos'],['tomorrow','documentos vencem amanhã'],['noDeadline','documentos sem prazo'],['changed','previsões alteradas']].map(([k,l])=><Link to={get(k).path} key={k}><AlertTriangle size={15}/><strong>{number(get(k).value)}</strong><span>{l}</span><ArrowRight size={13}/></Link>)}</div></section></div>
      </>;
    }}</Result>
  </div>;
}
