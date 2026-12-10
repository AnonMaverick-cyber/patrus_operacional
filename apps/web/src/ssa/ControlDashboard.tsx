import { ArrivalSound } from './ArrivalSound';
import {documentNoticeKind} from './DocumentNotice';
import {DocumentCards, DocumentCounts, DocumentDialog, DocumentDialogFooter} from './DocumentDialog';
import {DocumentDrawer} from './OperationalTable';
import {TripDocumentSignals, type SignalGroup} from './TripDocumentSignals';
import {DeadlineLoadTable, deadlineLoad} from './DeadlineLoadTable';
import {useDocumentDetails} from './DocumentDetails';
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Activity, AlertTriangle, ArrowRight, ArrowUpRight, CalendarDays, ChevronDown, ChevronRight, FileText, Flag, LayoutGrid, LayoutList, ListFilter, FileSpreadsheet, MapPin, Monitor, MoreVertical, Package, RefreshCw, Search, Table2, Truck, Warehouse, X } from 'lucide-react';
import { api, can, number } from '../api';
import { useMediaQuery } from '../layout/useMediaQuery';
import { Imports, ImportProgress } from './Imports';
import { Button, Modal, useFeedback } from '../ui';
import { usePortal } from '../App';
import { dayLabel, Result, root, stamp, useRead, type Row } from './common';
import { ArrivalCell, FinalDistanceCell, LocationCell } from './TowerVisuals';
import { offsetDay, planningDays, shortDay, weekday } from './tower-dates';
import { OfflineTrackingMap } from './OfflineTrackingMap';
import './tower-location.css';
import './dashboard-planning.css';
import './dashboard-trip-blocks.css';

const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
const colors = ['var(--red)', 'var(--orange)', 'var(--info)', '#0891B2', '#7C3AED', '#15803D', '#BE185D', '#475569', '#A16207', '#0F766E', '#4F46E5', '#9A3412'];
const priorityLabels: Record<string, string> = { P0: 'Crítica', P1: 'Alta', P2: 'Atenção', P3: 'Normal', P4: 'Baixa' };
function tripStageColor(stage?: Row, key = stage?.key) {
  if (key === 'unloading') return '#00864B';
  if (stage?.color) return stage.color;
  if (key === 'transfer') return '#2563EB';
  return key === 'distribution' ? '#16A34A' : '#64748B';
}

function stageTextColor(hex: string) {
  const [red, green, blue] = [1, 3, 5].map(offset => {
    const channel = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  return luminance > 0.179 ? '#000000' : '#ffffff';
}

const trackingScopes: Record<string, string> = { destination: 'Destino final', next_stop: 'Próxima parada', unknown: 'Destino a confirmar' };
const tripPath = (row: Row) => root + 'viagens/' + encodeURIComponent(row.trip);
const plateList = (row: Row) => [...new Set([row.trailer1 || row.trailer, row.trailer2].filter(Boolean))] as string[];
const plateKey = (value: unknown) => String(value || '').replace(/[^a-z0-9]/gi, '').toUpperCase();
const activeUnloadingPlate = (row: Row, plates = plateList(row)) => row.statusKey !== 'unloading' ? ''
  : row.activeTrailer || (plates.length === 1 ? plates[0] : '');
const tripStatusText = (row: Row, label: string) => {
  if (row.statusKey !== 'unloading') return label;
  const active = activeUnloadingPlate(row);
  return active ? `${label} · ${active}` : `${label} · placa a confirmar`;
};
const priorityClass = (priority: string) => priority || 'unknown';

function PanelTitle({ icon: Icon, title, children }: { icon: typeof Activity; title: string; children?: ReactNode }) {
  return <div className="ops-panel-title"><h2><Icon size={18} aria-hidden="true"/>{title}</h2>{children}</div>;
}

function PlateLabels({ row }: { row: Row }) {
  const plates = plateList(row);
  const active = activeUnloadingPlate(row, plates);
  const unloading = row.statusKey === 'unloading';
  return <span className={'ops-plates' + (unloading ? ' ops-plates--unloading' : '')} aria-label={unloading ? 'Placas e situação das carretas' : 'Placas das carretas'}>{plates.length ? plates.map((plate, index) => {
    const isActive = Boolean(active) && plateKey(active) === plateKey(plate);
    return <span key={plate} data-unloading={isActive || undefined}>
      <span>{plates.length > 1 ? 'Carreta ' + (index + 1) : 'Carreta'}</span><b>{plate}</b>
      {unloading && <small className={isActive ? 'is-unloading' : active ? 'is-idle' : 'is-unconfirmed'}>
        {isActive ? 'Em descarregamento' : active ? 'Fora da doca' : 'Placa a confirmar'}
      </small>}
    </span>;
  }
  ) : <span className="ops-muted">Carreta não informada</span>}</span>;
}

function Priority({ value }: { value: string }) {
  return <span className={'ops-priority ' + priorityClass(value)}>{value || '—'}{priorityLabels[value] && ' · ' + priorityLabels[value]}</span>;
}

type DocumentSelection = { query: string; label: string };

function DocumentPopup({ selection, onClose }: { selection: DocumentSelection; onClose: () => void }) {
  const params=new URLSearchParams(selection.query);
  if(params.get('measureFilter')==='critical')return <DocumentDrawer query={params} title={selection.label} close={onClose}/>;
  return <DashboardDocumentList selection={selection} onClose={onClose}/>;
}
function DashboardDocumentList({selection,onClose}:{selection:DocumentSelection;onClose:()=>void}){
  const [page, setPage] = useState(1);
  const filters = new URLSearchParams(selection.query);
  const notice = documentNoticeKind(filters);
  const path=(pageNumber:number)=>{
    const params=new URLSearchParams(selection.query);
    params.set('pageSize','12');
    params.set('page',String(pageNumber));
    return 'documents?'+params;
  };
  const query=useRead(path(page));
  const details=useDocumentDetails({page,data:query.data,readPage:(number,signal)=>api('/ssa/'+path(number),{signal})});
  return <DocumentDialog title={details.title || 'Documentos em aberto'} subtitle={details.active ? undefined : selection.label} onClose={onClose}
    footer={!details.active && <DocumentDialogFooter query={filters} total={query.data?.total} page={page} pageSize={query.data?.pageSize || 12} setPage={setPage}/>}>
    {details.detail}
    <div hidden={details.active}><Result q={query}>{data => <>
      <DocumentCounts total={data.total}/>
      <DocumentCards rows={data.items} notice={notice} onOpen={details.open}/>
    </>}</Result></div>
  </DocumentDialog>;
}

function StatusRanking({ rows, total, unit }: { rows: Row[]; total: number; unit: string }) {
  const [documents, setDocuments] = useState<DocumentSelection | null>(null);
  const sorted = [...rows].sort((a, b) => Number(b.value) - Number(a.value));
  const unitLabel = unit === 'documents' ? 'documentos' : 'volumes';
  const slices = sorted.map((row, index) => ({ label: row.label || 'Sem status', query: (row.label ? 'filter=open&status=' + encodeURIComponent(row.label) : 'filter=noStatus'), value: Number(row.value), color: colors[index % colors.length] }));
  const leaders = slices.slice(0, 5);
  if (slices.length > 5) leaders.push({ label: 'Demais status', query: 'filter=open&otherStatuses=' + encodeURIComponent(JSON.stringify(sorted.slice(0, 5).map(row => row.label || ''))), value: slices.slice(5).reduce((sum, item) => sum + item.value, 0), color: 'var(--muted)' });
  let end = 0;
  const stops = leaders.map(item => {
    const start = end;
    end += total ? item.value / total * 100 : 0;
    return item.color + ' ' + start + '% ' + end + '%';
  });
  return <div className="ops-ranking status-ranking">
    {documents && <DocumentPopup selection={documents} onClose={() => setDocuments(null)}/>}
    <div className="ops-status-overview">
      <div className="benner-participation">
        <div className="benner-ring" role="img" aria-label={'Distribuição dos ' + number(total) + ' ' + unitLabel + ' por status. ' + slices.map(item => item.label + ': ' + number(item.value) + ' (' + percent.format(total ? item.value / total : 0) + ')').join('. ')} key={unit + ':' + leaders.map(item=>item.value).join(',')} style={{ background: total ? 'conic-gradient(' + stops.join(',') + ')' : 'var(--soft)' } as CSSProperties}>
          <svg className="benner-ring-reveal" viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="40" pathLength="100" fill="none" stroke="var(--soft)" strokeWidth="22" strokeDasharray="100 100" strokeDashoffset="-100" transform="rotate(-90 50 50)"/>
          </svg>
          <span><strong>{number(total)}</strong></span>
        </div>
        <div><h3>Participação por status · {unitLabel}</h3>{leaders.map(item => <button type="button" aria-haspopup="dialog" key={item.query} onClick={() => setDocuments(item)} className="benner-share"><span><i aria-hidden="true" style={{ background: item.color }}/>{item.label}</span>
          <strong>{percent.format(total ? item.value / total : 0)}</strong><span className="sr-only">Ver documentos</span></button>)}</div>
      </div>
    </div>
  </div>;
}

const isSsa = (label: string) => /(^SSA$|[-–—] *SSA$)/i.test(label || '');

function locationTotals(rows: Row[]) {
  const inSsa = rows.reduce((sum, row) => sum + (isSsa(row.label) ? Number(row.value) : 0), 0);
  const outside = rows.reduce((sum, row) => sum + (row.label && !isSsa(row.label) ? Number(row.value) : 0), 0);
  const unknown = rows.reduce((sum, row) => sum + (!row.label ? Number(row.value) : 0), 0);
  const positionTotal = inSsa + outside + unknown;
  return { inSsa, outside, unknown, positionTotal };
}

const branchColors: Record<string, string> = { SAO: '#e67700', FEC: '#008579', CPQ: '#8c4fd0', VIX: '#c54080' };

function branchColor(label: string) {
  const code = label.split(/\s+[-–—]\s+/).at(-1)?.split('/')[0].trim().toUpperCase() || label;
  if (branchColors[code]) return branchColors[code];
  const hash = Array.from(code).reduce((value, letter) => (Math.imul(value, 31) + letter.charCodeAt(0)) >>> 0, 0);
  return 'hsl(' + hash % 360 + ' 68% 44%)';
}
function BranchLocations({ rows, totals }: { rows: Row[]; totals: ReturnType<typeof locationTotals> }) {
  const { inSsa, unknown, positionTotal } = totals;
  const branchPath = (label: string) => root + 'armazem?' + new URLSearchParams({ filter: 'open', currentBranches: JSON.stringify([label]) });
  const branches = rows.filter(row => row.label && !isSsa(row.label) && Number(row.value) > 0)
    .map(row => ({ label: String(row.label), value: Number(row.value), color: branchColor(row.label), path: branchPath(row.label) }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, 'pt-BR'));
  const [expanded, setExpanded] = useState(false);
  const slices = [{ label: 'Em SSA', value: inSsa, color: 'var(--info)', path: root + 'documentos?filter=ssa' }, ...branches];
  if (unknown > 0) slices.push({ label: 'Filial não informada', value: unknown, color: 'var(--muted)', path: branchPath('') });
  const legendItem = (slice: typeof slices[number]) => <Link key={slice.label} to={slice.path}>
    <i aria-hidden="true" style={{background:slice.color}}/><span>{slice.label}</span><strong>{number(slice.value)}</strong>
  </Link>;
  return <section className="panel ops-location">
    <PanelTitle icon={Warehouse} title="Localização informada no Benner"/>
    <div className="location-chart">
      <svg viewBox="0 0 120 120" role="img" aria-label={'Distribuição da localização. ' + slices.map(slice => slice.label + ': ' + number(slice.value) + ' (' + percent.format(positionTotal ? slice.value / positionTotal : 0) + ')').join('. ')}>
        <circle cx="60" cy="60" r="48" fill="none" stroke="var(--border)" strokeWidth="12"/>
        {positionTotal > 0 && slices.map((slice, index) => {
          const share = slice.value / positionTotal * 100;
          const offset = slices.slice(0,index).reduce((sum,item) => sum + item.value,0) / positionTotal * 100;
          return slice.value > 0 && <circle key={slice.label} cx="60" cy="60" r="48" fill="none" stroke={slice.color} strokeWidth="12"
            pathLength="100" strokeDasharray={share + ' ' + (100-share)} strokeDashoffset={-offset} transform="rotate(-90 60 60)"/>;
        })}
        <text x="60" y="60" dominantBaseline="central" textAnchor="middle" className="location-chart-number">{positionTotal ? percent.format(inSsa / positionTotal) : '—'}</text>
      </svg>
      <div className="location-key">
        <div className="location-columns" aria-hidden="true"><span>Filial</span><span>Documentos</span></div>
        <div className="location-list" data-expanded={expanded}>
          {(expanded ? slices : slices.slice(0, 5)).map(legendItem)}
        </div>
        {slices.length > 5 && <button className="location-toggle" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Mostrar menos' : 'Ver mais ' + number(slices.length - 5)}
        </button>}
      </div>
    </div>
    {!rows.length && <p className="ops-empty">Nenhuma posição informada.</p>}
    <Link className="ops-panel-footer" to={root + 'armazem'}>Consultar presença física<ArrowRight size={15}/></Link>
  </section>;
}
function tripDocumentsQuery(row: Row, scope: string) {
  const source = new URLSearchParams(scope);
  source.set('trip', row.trip);
  if (row.statusKey === 'distribution') source.set('statuses', 'distribution');
  const params = new URLSearchParams({ tripQuery: source.toString(), filter: 'open' });
  if (row.statusKey === 'distribution') params.set('status', 'Distribuído');
  return params;
}

function TripDetails({ row, scope }: { row: Row; scope: string }) {
  const documentsQuery = row.statusKey === 'distribution'
    ? tripDocumentsQuery(row, scope).toString()
    : 'trip=' + encodeURIComponent(row.trip) + (scope ? '&' + scope : '');
  return <dl className="ops-trip-details fleet-more">
    <div><dt>Carretas</dt><dd>{plateList(row).join(' / ') || 'Não informadas'}</dd></div>
    <div><dt>Cavalo</dt><dd>{row.tractor || 'Não informado'}</dd></div>
    <div><dt>Volumes</dt><dd>{number(row.volumes)}</dd></div>
    <div><dt>Documentos</dt><dd><Link to={root + 'documentos?' + documentsQuery}>{number(row.docs)}</Link></dd></div>
    <div><dt>Localização</dt><dd><LocationCell row={row}/></dd></div>
    <div><dt>Previsão</dt><dd><ArrivalCell row={row}/></dd></div>
    {row.statusKey === 'transfer' && <div><dt>Km até SSA</dt><dd><FinalDistanceCell row={row}/></dd></div>}
    {row.reconciliationLabel && <div><dt>Conciliação</dt><dd>{row.reconciliationLabel}</dd></div>}
    <Link className="ops-detail-link" to={tripPath(row)}>Abrir viagem completa<ArrowRight size={15}/></Link>
  </dl>;
}

type PlanningDay = ReturnType<typeof planningDays>[number];

function DashboardTripBlock({ row, stage, distance, days, periodCount, expanded, onToggle, onOpenDate, onOpenDocuments, scope }: {
  row: Row;
  stage?: Row;
  distance: number;
  days: PlanningDay[];
  periodCount: number;
  expanded: boolean;
  onToggle: () => void;
  onOpenDate: (day: PlanningDay) => void;
  onOpenDocuments: (title: string, filter: Record<string, string>) => void;
  scope: string;
}) {
  const line = row.line || 'Linha não informada';
  const stops = String(line).split(/\s*(?:→|->)\s*/);
  const hasRoute = stops.length === 2 && stops.every(Boolean);
  const metrics = [
    { label: 'Documentos', value: row.docs, icon: FileText, tone: 'documents' },
    { label: 'Volumes', value: row.volumes, icon: Package, tone: 'volumes' },
    { label: 'Prioritários', value: row.criticalDocs || 0, icon: Flag, tone: 'priority',
      open: row.criticalDocs > 0 ? () => onOpenDocuments('Documentos prioritários (P0 e P1)', { measureFilter: 'critical' }) : undefined },
  ];

  const stageColor = tripStageColor(stage, row.statusKey);
  return <li className="ops-block-card" style={{ '--trip-color': stageColor, '--block-stage-ink': stageTextColor(stageColor) } as CSSProperties}>
    <header className="ops-block-header">
      <div className="ops-block-status">
        <span className="ops-trip-state"><i aria-hidden="true"/>{tripStatusText(row, stage?.label || row.status || 'Sem posição')}</span>
        <Priority value={row.priority}/>
      </div>
      <h3><Link to={tripPath(row)}>{row.trip}<ArrowUpRight size={16} aria-hidden="true"/></Link></h3>
      <div className="ops-block-route">
        {hasRoute ? <>
          <span className="sr-only">{line}</span>
          <span className="ops-block-stops" aria-hidden="true">
            <span>{stops[0]}</span><span className="ops-block-route-line"><ArrowRight size={16}/></span><span>{stops[1]}</span>
          </span>
        </> : <span className="ops-block-line-label">{line}</span>}
        {row.statusKey === 'transfer' && <span className="ops-block-distance"><MapPin size={14} aria-hidden="true"/>
          {Number.isFinite(distance) ? number(distance) + ' km' : 'Distância indisponível'}
        </span>}
        {row.statusKey === 'distribution' && <span className="ops-block-line-label">{row.arrivalLabel || 'Aguardando início da transferência'}</span>}
      </div>
    </header>
    <div className="ops-block-body">
      <div className="ops-block-vehicle"><Truck size={17} aria-hidden="true"/><PlateLabels row={row}/></div>
      <div className="ops-block-kpis" role="group" aria-label="Totais da viagem">{metrics.map(({ label, value, icon: Icon, tone, open }) => {
        const valueLabel = number(value);
        const content = <><span className="ops-block-metric-label">{label}</span>
          <strong className="ops-block-metric-value"><Icon size={16} aria-hidden="true"/><span>{valueLabel}</span>
            {open && <ArrowUpRight size={14} className="ops-block-metric-arrow" aria-hidden="true"/>}</strong></>;
        return open ? <button key={tone} className="ops-block-metric" type="button" data-tone={tone}
          aria-haspopup="dialog" aria-label={label + ' ' + valueLabel} onClick={open}>{content}</button>
          : <div key={tone} className="ops-block-metric" data-tone={tone}>{content}</div>;
      })}</div>
      <div className="ops-block-schedule">
        <div className="ops-block-schedule-heading"><h4><CalendarDays size={16} aria-hidden="true"/>Vencimentos</h4>
          <span><b>{number(periodCount)}</b> nos dias exibidos</span>
        </div>
        <div className="ops-block-dates">{days.map(day => {
          const { docs: count, volumes } = deadlineLoad(row, day.date);
          const content = <>
            <span className="ops-block-date-label"><b>{day.label}</b><time dateTime={day.date}>{shortDay(day.date)}</time></span>
            <span className="ops-block-date-count"><strong>{number(count)}</strong> {count === 1 ? 'doc.' : 'docs.'}</span>
            {row.statusKey === 'distribution' && <span className="ops-distributed-date-volumes">{number(volumes)} vol.</span>}
          </>;
          return count > 0 ? <button key={day.date} className="ops-block-date" data-offset={day.offset} type="button"
            aria-haspopup="dialog" aria-label={`${day.label}, ${dayLabel(day.date)}. Ver ${number(count)} ${count === 1 ? 'documento' : 'documentos'} da viagem ${row.trip}${row.statusKey === 'distribution' ? `. ${number(volumes)} volumes` : ''}`}
            onClick={() => onOpenDate(day)}>{content}<ArrowUpRight size={15} className="ops-block-date-arrow" aria-hidden="true"/></button>
            : <div key={day.date} className="ops-block-date" data-offset={day.offset}>{content}</div>;
        })}</div>
      </div>
      <TripDocumentSignals row={row} group="activity" open={onOpenDocuments}/>
      <button className="ops-block-toggle" type="button" aria-expanded={expanded}
        aria-label={(expanded ? 'Recolher' : 'Ver') + ' detalhes da viagem ' + row.trip} onClick={onToggle}>
        {expanded ? 'Recolher detalhes' : 'Ver detalhes'}<ChevronDown size={18} aria-hidden="true"/>
      </button>
      {expanded && <div className="ops-block-details"><TripDetails row={row} scope={scope}/></div>}
    </div>
  </li>;
}

function DashboardTripBoard({ rows, statuses, days, counts, scope, blocks, onToggleBlocks, filter, onFilter }: {
  scope: string;
  rows: Row[];
  statuses: Row[];
  days: PlanningDay[];
  counts: Record<string, number>;
  blocks: boolean;
  onToggleBlocks: () => void;
  filter: string;
  onFilter: (value: string) => void;
}) {
  const mobile = useMediaQuery('(max-width: 720px)');
  const [search, setSearch] = useState(''), [showFilters, setShowFilters] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const term = search.trim().toLocaleLowerCase('pt-BR');
  const plateTerm = term.replace(/[\s-]/g, '');
  const matchesSearch = (row: Row) => !term
    || [row.trip, row.line].some(value => String(value || '').toLocaleLowerCase('pt-BR').includes(term))
    || Boolean(plateTerm && [...plateList(row), row.tractor].some(plate =>
      String(plate || '').toLocaleLowerCase('pt-BR').replace(/[\s-]/g, '').includes(plateTerm)));
  const remainingKm = (row: Row) => row.statusKey === 'transfer' && row.distanceScope === 'destination' && Number.isFinite(row.distanceKm) && row.distanceKm >= 0 ? row.distanceKm : Infinity;
  const tripRoute = (row: Row) => {
    const line = row.line || 'Linha não informada';
    if (row.statusKey !== 'transfer') return line;
    const km = remainingKm(row);
    return line + ' · ' + (Number.isFinite(km) ? number(km) + ' km' : 'Distância indisponível');
  };
  const visible = rows.filter(row => matchesSearch(row) && (filter === 'all' || (filter === 'critical' ? ['P0', 'P1'].includes(row.priority) : row.statusKey === filter))).sort((a,b) => {
      if ((a.statusKey === 'transfer') !== (b.statusKey === 'transfer')) return a.statusKey === 'transfer' ? -1 : 1;
      if (a.statusKey !== 'transfer') return 0;
      const left = remainingKm(a), right = remainingKm(b);
      return left === right ? String(a.trip).localeCompare(String(b.trip), 'pt-BR', {numeric:true}) : left - right;
    });
  const dailyTotals = days.map(day => visible.reduce((sum, row) => sum + Number(row.byDate?.[day.date]?.docs || 0), 0));
  const tripTotal = (row: Row) => days.reduce((sum, day) => sum + Number(row.byDate?.[day.date]?.docs || 0), 0);
  const periodTotal = dailyTotals.reduce((sum, count) => sum + count, 0);
  const grandTotal = visible.reduce((sum,row) => sum + Number(row.docs || 0), 0);
  const distributed = rows.filter(row => row.statusKey === 'distribution');
  const distributedDocs = distributed.reduce((total, row) => total + Number(row.docs || 0), 0);
  const distributedVolumes = distributed.reduce((total, row) => total + Number(row.volumes || 0), 0);
  const distributedLoads = days.map(({date}) => {
    const total = {date, docs: 0, volumes: 0};
    for (const row of distributed) {
      const load = deadlineLoad(row, date);
      total.docs += load.docs;
      total.volumes += load.volumes;
    }
    return total;
  });
  const choose = (value: string) => { onFilter(value); setExpanded(null); };
  const clearSearch = () => { setSearch(''); searchInput.current?.focus(); };
  const [documents, setDocuments] = useState<DocumentSelection | null>(null);
  const distributionQuery = new URLSearchParams(scope);
  distributionQuery.set('statuses', 'distribution');
  const openDistributedDate = (date: string) => {
    const query = new URLSearchParams({tripQuery: distributionQuery.toString(), filter:'open', status:'Distribuído', dueDate:date});
    setDocuments({label:'Distribuído · FEC → SSA · '+dayLabel(date), query:query.toString()});
  };
  const openTripDocuments = (row: Row, title: string, filter: Record<string, string>) => {
    const params=tripDocumentsQuery(row, scope);
    for (const [key, value] of Object.entries(filter)) params.set(key, value);
    setDocuments({label:row.trip+' · '+title,query:params.toString()});
  };
  const signals = (row: Row, group?: SignalGroup) => <TripDocumentSignals row={row} group={group}
    open={(title, filter) => openTripDocuments(row, title, filter)}/>;
  const openDate = (row: Row, day: PlanningDay) => {
    const label = 'Viagem ' + row.trip + ' · ' + dayLabel(day.date);
    const params = row.statusKey === 'distribution' ? tripDocumentsQuery(row, scope) : new URLSearchParams(scope);
    if (row.statusKey !== 'distribution') params.set('trip', row.trip);
    params.set('filter', 'open');
    params.set('dueDate', day.date);
    setDocuments({ label, query: params.toString() });
  };
  const dateButton = (row: Row, day: PlanningDay) => {
    const {docs, volumes} = deadlineLoad(row, day.date);
    const documentCount = docs > 0 ? <button type="button" className="has-docs" aria-haspopup="dialog"
      onClick={() => openDate(row, day)}>{number(docs)}<span className="ops-docs-unit"> docs.</span><span className="sr-only"> Ver documentos · Viagem {row.trip} · {dayLabel(day.date)}</span></button> : <span>0</span>;
    return row.statusKey === 'distribution' ? <div className="ops-distributed-date-counts">{documentCount}
      <small className="ops-distributed-date-volumes">{number(volumes)} vol.</small></div> : documentCount;
  };
  const statusFor = (row: Row) => statuses.find(status => status.key === row.statusKey);
  const state = (row: Row) => <span className="ops-trip-state"><i aria-hidden="true"/>{tripStatusText(row, statusFor(row)?.label || row.status || 'Sem posição')}</span>;
  const ViewIcon = blocks ? (mobile ? LayoutList : Table2) : LayoutGrid;
  return <div className="ops-trip-board" role="region" aria-label="Viagens da operação">
    {documents && <DocumentPopup selection={documents} onClose={() => setDocuments(null)}/>}
    <section className="ops-distributed-planning" aria-label="Programação FEC para SSA"
      style={{ '--trip-color': tripStageColor(statuses.find(status => status.key === 'distribution'), 'distribution') } as CSSProperties}>
      <div className="ops-distributed-heading">
        <div><h3>Distribuído <span>FEC → SSA</span></h3><p>Aguardando início da transferência</p></div>
        <button type="button" aria-pressed={filter === 'distribution'} onClick={() => choose(filter === 'distribution' ? 'all' : 'distribution')}>
          <ListFilter size={15} aria-hidden="true"/>Filtrar distribuídos
        </button>
      </div>
      <dl>
        <div><dt>Viagens</dt><dd>{number(distributed.length)}</dd></div>
        <div><dt>Documentos</dt><dd>{number(distributedDocs)}</dd></div>
        <div><dt>Volumes</dt><dd>{number(distributedVolumes)}</dd></div>
      </dl>
      {distributed.length > 0 && <DeadlineLoadTable loads={distributedLoads} label="Distribuídos da FEC por vencimento" onOpen={openDistributedDate}/>}
      <Link className="ops-distributed-tower" to={root+'torre?'+distributionQuery}>Planejar na Torre <ArrowRight size={15} aria-hidden="true"/></Link>
    </section>
    <div className="ops-fleet-tools">
      <div className="ops-search"><Search size={16} aria-hidden="true"/>
        <input ref={searchInput} type="search" aria-label="Buscar viagem" placeholder="Viagem, linha ou placa" value={search} onChange={event => setSearch(event.target.value)}/>
        {search && <button type="button" aria-label="Limpar busca" onClick={clearSearch}><X size={16} aria-hidden="true"/></button>}
      </div>
      <div className="ops-fleet-filters">
        <button type="button" className="ops-blocks-switch" data-active={blocks} onClick={onToggleBlocks}>
          <ViewIcon size={16} aria-hidden="true"/>{blocks ? (mobile ? 'Modo cartões' : 'Modo tabela') : 'Modo blocos'}
        </button>
        <button type="button" aria-pressed={filter === 'all'} onClick={() => choose('all')}>Todas <b>{number(counts.all ?? rows.length)}</b></button>
        <button type="button" aria-pressed={filter === 'critical'} onClick={() => choose('critical')}>Críticas <b>{number(counts.critical ?? rows.filter(row => ['P0', 'P1'].includes(row.priority)).length)}</b></button>
        <button type="button" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}><ListFilter size={16}/>Filtros{!['all', 'critical'].includes(filter) && <span className="ops-filter-dot" aria-label="Filtro de etapa ativo"/>}</button>
      </div>
    </div>
    {showFilters && <div className="ops-extra-filters"><label>Etapa da viagem<select aria-label="Filtrar etapa da viagem" value={filter} onChange={event => choose(event.target.value)}>
      <option value="all">Todas as etapas</option><option value="critical">Somente críticas</option>
      {statuses.filter(status => !['all', 'critical'].includes(status.key)).map(status => <option key={status.key} value={status.key}>{status.label}</option>)}
    </select></label><button type="button" className="ops-text-button" onClick={() => choose('all')}>Limpar filtros</button></div>}
    <p className="ops-trip-count" role="status">{number(visible.length)} de {number(rows.length)} viagens</p>
    {!visible.length ? <div className="ops-empty"><Search size={24} aria-hidden="true"/><span>{rows.length ? 'Nenhuma viagem corresponde à busca e aos filtros.' : 'Nenhuma viagem na consulta atual.'}</span>{rows.length > 0 && <button type="button" className="ops-text-button" onClick={() => { choose('all'); clearSearch(); }}>Limpar busca e filtros</button>}</div> : blocks ?
      <ul className="ops-blocks-grid" aria-label="Blocos de viagens">{visible.map(row => <DashboardTripBlock key={row.trip} row={row}
        stage={statusFor(row)} distance={remainingKm(row)} days={days} periodCount={tripTotal(row)}
        expanded={expanded === row.trip} onToggle={() => setExpanded(current => current === row.trip ? null : row.trip)}
        onOpenDate={day => openDate(row, day)} onOpenDocuments={(title, filter) => openTripDocuments(row, title, filter)} scope={scope}/>)}</ul> : mobile ?
       <ul className="ops-mobile-trips" aria-label="Cartões de viagens">{visible.map(row => <li key={row.trip} className="ops-mobile-trip" style={{ '--trip-color': tripStageColor(statusFor(row)) } as CSSProperties}>
         <div className="ops-mobile-trip-heading"><div><Link to={tripPath(row)}><strong>{row.trip}</strong></Link><small>{tripRoute(row)}</small>{signals(row)}</div><Priority value={row.priority}/></div>
         <div className="ops-block-meta"><PlateLabels row={row}/>{state(row)}</div>
         <div className="ops-mobile-dates">{days.map(day => <div key={day.date} className={day.offset === 1 ? 'is-tomorrow' : ''}><span><CalendarDays size={15}/>{day.label} <small>{shortDay(day.date)}</small></span>{dateButton(row, day)}</div>)}<div className="ops-row-sum"><span>Nos dias exibidos</span><strong>{number(tripTotal(row))}</strong></div><div className="ops-row-sum"><span>Total da viagem</span><strong>{number(row.docs)}</strong></div></div>
        <button className="ops-details-button" type="button" aria-expanded={expanded === row.trip} aria-label={(expanded === row.trip ? 'Recolher' : 'Ver') + ' detalhes da viagem ' + row.trip} onClick={() => setExpanded(expanded === row.trip ? null : row.trip)}>{expanded === row.trip ? 'Recolher detalhes' : 'Ver detalhes'}<ChevronDown size={16}/></button>
        {expanded === row.trip && <TripDetails row={row} scope={scope}/>}
      </li>)}</ul> :
      <div className="ops-ledger-wrap" role="region" aria-label="Tabela de viagens" tabIndex={0}><table className="ops-ledger" aria-label="Documentos em aberto por viagem e vencimento">
        <thead><tr><th scope="col">Viagem / rota</th><th scope="col">Carreta</th><th scope="col">Situação</th><th scope="col">Prioridade</th>{days.map(day => <th scope="col" key={day.date} className={'ops-date-column' + (day.offset === 1 ? ' is-tomorrow' : '')}>{day.label}<small>{shortDay(day.date)}</small></th>)}<th scope="col" className="ops-row-sum">Nos dias exibidos</th><th scope="col" className="ops-row-sum">Total da viagem</th><th scope="col"><span className="sr-only">Detalhes</span></th></tr></thead>
        <tbody>{visible.map(row => <Fragment key={row.trip}><tr style={{ '--trip-color': tripStageColor(statusFor(row)) } as CSSProperties}>
          <th scope="row"><Link to={tripPath(row)}>{row.trip}</Link><small>{tripRoute(row)}</small>{signals(row,'activity')}</th>
          <td className="ops-plate-cell"><PlateLabels row={row}/></td>
          <td>{state(row)}</td><td><Priority value={row.priority}/>{signals(row,'priority')}</td>
          {days.map(day => <td className={'ops-date-column' + (day.offset === 1 ? ' is-tomorrow' : '')} key={day.date}>{dateButton(row, day)}</td>)}
          <td className="ops-row-sum">{number(tripTotal(row))}</td><td className="ops-row-sum">{number(row.docs)}</td>
          <td><button className="ops-row-toggle" type="button" aria-expanded={expanded === row.trip} aria-label={(expanded === row.trip ? 'Recolher' : 'Ver') + ' detalhes da viagem ' + row.trip} onClick={() => setExpanded(expanded === row.trip ? null : row.trip)}><ChevronRight size={17}/></button></td>
        </tr>{expanded === row.trip && <tr><td colSpan={days.length + 7}><TripDetails row={row} scope={scope}/></td></tr>}</Fragment>)}</tbody>
        <tfoot><tr><th scope="row" colSpan={4}>Total geral</th>
          {days.map((day,index) => <td className="ops-date-column" key={day.date}>{number(dailyTotals[index])}</td>)}<td className="ops-row-sum">{number(periodTotal)}</td><td className="ops-row-sum">{number(grandTotal)}</td><td/>
        </tr></tfoot>
      </table></div>}
    {(mobile || blocks) && visible.length > 0 && <div className={'ops-mobile-sum' + (blocks ? ' ops-block-total' : '')}><strong>Total geral · {number(grandTotal)} documentos</strong><span>Nos dias exibidos · {number(periodTotal)}</span>
      {days.map((day,index) => <span key={day.date}>{day.label} {shortDay(day.date)} <b>{number(dailyTotals[index])}</b></span>)}
    </div>}
  </div>;
}

const routeCode = (value?: string) => value?.match(/[-–—]\s*([A-Z0-9]{2,5})$/)?.[1] || value || 'Não informado';
function TrackedTrip({ row, arrivedAt }: { row: Row; arrivedAt?: string }) {
  const progress = arrivedAt ? 100 : typeof row.progress === 'number' && row.progress >= 0 && row.progress <= 100 ? row.progress : null;
  const alerts = (row.alerts || []).flatMap((label: string) => {
    if (label === 'Previsão de chegada ultrapassada') return arrivedAt ? [] : ['Previsão anterior vencida · aguardando atualização'];
    if (arrivedAt && label === 'Próxima de Salvador') return [];
    return [label];
  });
  const scope = trackingScopes[row.distanceScope] || trackingScopes.unknown;
  return <li className="ops-tracked-trip"><details>
    <summary><Truck size={20} aria-hidden="true"/><div className="ops-tracked-route"><strong>{routeCode(row.origin)} → {routeCode(row.destination)}</strong><span title={row.location}>{row.location || 'Localização não informada'}</span><PlateLabels row={row}/></div>
      <div className="ops-tracked-timing"><strong>{row.distanceKm == null ? 'Distância indisponível' : number(row.distanceKm) + ' km'}</strong><small>{scope}</small><span>{arrivedAt ? 'Chegada registrada · ' + stamp(arrivedAt) : row.eta ? stamp(row.eta) : 'Previsão indisponível'}</span></div>
      <ChevronDown className="ops-tracked-chevron" size={17}/><span className="ops-tracked-meta">GPS: {stamp(row.observedAt)}</span>
      <span className={'ops-route-progress'+(arrivedAt?' arrived':'')}><span>{arrivedAt ? 'Chegada registrada' : 'Percurso informado'}<b>{progress == null ? 'Sem percentual' : number(progress) + '%'}</b></span>
        {progress != null && <progress aria-label="Progresso da viagem" value={progress} max={100}/>}</span>
      {alerts.length > 0 && <span className="ops-tracked-warning"><AlertTriangle size={13}/>{alerts[0]}{alerts.length > 1 && ' +' + (alerts.length - 1)}</span>}
    </summary>
    <dl className="ops-tracked-fields">
      <div><dt>Viagem</dt><dd>{row.trip}</dd></div><div><dt>Cavalo</dt><dd>{row.tractor || 'Não informado'}</dd></div>
      <div><dt>Motorista</dt><dd>{row.driver || 'Não informado'}</dd></div><div><dt>Origem</dt><dd>{row.origin || 'Não informada'}</dd></div>
      <div><dt>Destino</dt><dd>{row.destination || 'Não informado'}</dd></div><div><dt>Localização completa</dt><dd>{row.location || 'Não informada'}</dd></div>
      <div><dt>Previsão de chegada</dt><dd>{stamp(row.eta)} · {trackingScopes[row.etaScope] || trackingScopes.unknown}</dd></div>
      {row.nextStop && <div><dt>Próxima parada</dt><dd>{row.nextStop}</dd></div>}{row.departedAt && <div><dt>Saída</dt><dd>{stamp(row.departedAt)}</dd></div>}
      {row.progress != null && <div><dt>Progresso informado</dt><dd>{number(row.progress)}%</dd></div>}
      {row.latitude != null && row.longitude != null && <div><dt>Coordenadas</dt><dd>{row.latitude}, {row.longitude}</dd></div>}
      {alerts.length > 0 && <div><dt>Alertas</dt><dd>{alerts.join(' · ')}</dd></div>}
    </dl><Link className="ops-panel-footer" to={row.linkedTrip ? root + 'viagens/' + encodeURIComponent(row.linkedTrip) : root + 'apisul?q=' + encodeURIComponent(row.trip)}>Abrir detalhes de {row.tractor || row.trip}<ArrowRight size={15}/></Link>
  </details></li>;
}

function TrackingOverview({ q, page, setPage, trips }: { trips: Row[]; q: ReturnType<typeof useRead<Row>>; page: number; setPage: (page: number) => void }) {
  const {user}=usePortal();
  const soundKey='arrival-sound:'+user.id+':'+user.branchId;
  const arrivals = new Map<string,string>(trips.filter(t=>t.arrivedAt).map(t=>[t.trip,t.arrivedAt]));
  const [showMap, setShowMap] = useState(false);
  return <section id="dashboard-rastreamento" tabIndex={-1} className="panel ops-tracking ct-tracking"><PanelTitle icon={MapPin} title="Rastreamento Apisul"><div className="tracking-actions"><button className="tracking-action" aria-label={showMap ? 'Recolher mapa' : 'Ver mapa das posições'} type="button" aria-expanded={showMap} onClick={() => setShowMap(!showMap)}><MapPin size={15}/>{showMap ? 'Recolher mapa' : 'Ver mapa'}</button><ArrivalSound key={soundKey} storageKey={soundKey} trips={trips}/></div></PanelTitle>
    <Result q={q}>{d => <>
      {d.apisul?.stale && <p className="ops-tracking-stale" role="status"><AlertTriangle size={15}/>{d.apisul.label}{d.apisulLast && ' · Captura válida: ' + stamp(d.apisulLast)}</p>}
      <p className="ops-tracking-count">{number(d.rows.length)} {d.rows.length === 1 ? 'viagem rastreada' : 'viagens rastreadas'}{(d.hasMore || page > 1) && ' · Página ' + page}</p>
      {showMap && <OfflineTrackingMap rows={d.rows} source={d.last?.source} capturedAt={d.last?.capturedAt}/>}
      {d.rows.length ? <ul className="ops-tracked-list" aria-label="Viagens rastreadas">{d.rows.map((row: Row) => <TrackedTrip key={row.id || row.trip} row={row} arrivedAt={row.match!=='conflict' ? arrivals.get(row.linkedTrip || row.trip) : undefined}/>)}</ul> : <div className="ops-empty">Nenhuma viagem rastreada nesta consulta.</div>}
      {(d.hasMore || page > 1) && <div className="ops-tracking-pages"><Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Viagens anteriores</Button><Button variant="secondary" disabled={!d.hasMore} onClick={() => setPage(page + 1)}>Próximas viagens</Button></div>}
      <Link className="ops-panel-footer" to={root + 'apisul'}>Abrir rastreamento<ArrowRight size={15}/></Link>
    </>}</Result>
  </section>;
}

function DeadlineChart({ rows }: { rows: Row[] }) {
  const future = rows.filter(row => row.date), max = Math.max(1, ...future.map(row => row.value));
  return <section className="panel ops-deadlines">
    <PanelTitle icon={CalendarDays} title="Distribuição de vencimentos"/>
    <p className="ops-source-note">Prazo atualizado · documentos em aberto</p>
    <div className="ops-deadline-summary"><Link to={rows[0].path}><span>Vencidos</span><strong>{number(rows[0].value)}</strong></Link><div>{rows.slice(-2).map(row => <Link to={row.path} key={row.label}>{row.label} <b>{number(row.value)}</b></Link>)}</div></div>
    <div className="ops-deadline-bars" role="group" aria-label="Documentos por data de vencimento">{future.map((row, index) => <Link key={row.date} to={row.path} title={row.label + ' · ' + number(row.value) + ' documentos'}>
      <span className="ops-deadline-number">{number(row.value)}</span><span className="ops-deadline-track"><i style={{ '--bar-height': row.value / max * 100 + '%', '--bar-color': index === 0 ? 'var(--red)' : 'var(--info)', '--bar-delay': index * 35 + 'ms' } as CSSProperties}/></span><span>{shortDay(row.date)}</span><span className="sr-only"> documentos em aberto</span>
    </Link>)}</div>
    <details className="ops-deadline-values"><summary>Consultar valores por prazo<ChevronDown size={15}/></summary><ul>{rows.map(row => <li key={row.label}><Link to={row.path}><span>{row.label}</span><strong>{number(row.value)}</strong></Link></li>)}</ul></details>
  </section>;
}

function DashboardMoreActions({ towerPath }: { towerPath: string }) {
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      if (details.current?.open && event.target instanceof Node && !details.current.contains(event.target)) details.current.open = false;
    }
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, []);
  return <details ref={details} className="ops-more" onKeyDown={event => {
    if (event.key === 'Escape' && event.currentTarget.open) {
      event.currentTarget.open = false;
      event.currentTarget.querySelector('summary')?.focus();
    }
  }}>
    <summary aria-label="Mais ações do dashboard"><MoreVertical size={20} aria-hidden="true"/></summary>
    <div><Link to={towerPath}><Truck size={16}/>Abrir torre</Link><Link to={root + 'relatorios'}><FileText size={16}/>Relatórios operacionais</Link></div>
  </details>;
}

export function ControlDashboard() {
  const { user } = usePortal();
  const q = useRead('dashboard');
  const [unit, setUnit] = useState<'documents' | 'volumes'>('documents');
  const [deadlineList,setDeadlineList]=useState<DocumentSelection|null>(null);
  const [reportDeadline,setReportDeadline]=useState('');
  const [showTripBlocks, setShowTripBlocks] = useState(false);
  const [tripFilter, setTripFilter] = useState('all');
  const tripParams=new URLSearchParams({importScope:'latest'});
  if(reportDeadline)tripParams.set('reportDeadline',reportDeadline);
  const planningScope = new URLSearchParams(tripParams);
  planningScope.set('includeDistributed', 'true');
  planningScope.set('distributedOrigin', 'FEC');
  const towerPath=root+'torre?'+planningScope;
  const filteredTrips=useRead('dashboard/trips?'+tripParams);
  const [trackingPage, setTrackingPage] = useState(1);
  const tracking = useRead<Row>(trackingPage === 1 ? 'tracking' : 'tracking?page=' + trackingPage);
  const isMobile = useMediaQuery('(max-width: 720px)');
  const dashboard = useRef<HTMLDivElement>(null);
  const animateSections = useMediaQuery('(prefers-reduced-motion: no-preference)');
  useEffect(() => {
    if (!animateSections || !dashboard.current || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('ops-revealed');
        observer.unobserve(entry.target);
      }
    });
    const sections = dashboard.current.querySelectorAll(':scope > .ops-summary, .ops-analytics-grid > section, .ops-main-grid > section, .ops-support-grid > section, .ops-support-side > section');
    sections.forEach(section => {
      if (!section.classList.contains('ops-revealed')) observer.observe(section);
    });
    return () => observer.disconnect();
  }, [animateSections, q.isPending, filteredTrips.isPending]);
  const busy = q.isFetching || tracking.isFetching || filteredTrips.isFetching;
  const { toast } = useFeedback();
  const [importOpen,setImportOpen] = useState(false);
  const [batchId,setBatchId]=useState(''),[inspectId,setInspectId]=useState('');
  async function refreshDashboard() {
    const results = await Promise.allSettled([q.refetch(), filteredTrips.refetch(), tracking.refetch()]);
    const failed = results.some(result => result.status === 'rejected' || result.value.isError);
    toast(failed ? 'Falha ao atualizar o painel. Confira as seções e tente novamente.' : 'Painel atualizado.', failed);
  }
  const integrationsPath = ['ADMIN', 'SUPERADMIN'].includes(user.role) ? root + 'saude' : root + 'apisul';
  return <div ref={dashboard} className="ct-dashboard ops-dashboard">
    <div className="ops-heading"><div><h1>Dashboard operacional</h1><p>Salvador · SSA{q.dataUpdatedAt ? '  |  Consulta: ' + stamp(new Date(q.dataUpdatedAt).toISOString()) : ' · Carregando a operação…'}</p></div><div className="ops-heading-actions">
      <Link className="button" to={root + 'tv'}><Monitor size={18} aria-hidden="true"/>Tela de TV</Link>
      {can(user, 'operational', 'import') && <button type="button" className="button secondary ops-import" onClick={()=>{setInspectId('');setImportOpen(true);}}><FileSpreadsheet size={16} aria-hidden="true"/>Importar planilha</button>}
      {batchId&&can(user,'operational','import')&&<ImportProgress key={batchId} id={batchId} onInspect={()=>{setInspectId(batchId);setImportOpen(true);}}/>}
      <Button variant="secondary" busy={busy} onClick={refreshDashboard}> {busy ? null : <RefreshCw size={16} aria-hidden="true"/>}Atualizar</Button>
      <Link className="button secondary ops-open-tower" to={towerPath}><Truck size={16}/>Abrir torre</Link>
      {isMobile ? <DashboardMoreActions towerPath={towerPath}/> : <Link className="button secondary" to={root + 'relatorios'}><FileText size={16}/>Relatórios</Link>}
    </div></div>
    {importOpen && can(user, 'operational', 'import') && <Modal title="Importar planilha" onClose={()=>setImportOpen(false)}><Imports embedded initialId={inspectId} onReceived={id=>{setBatchId(id);setImportOpen(false);}}/></Modal>}
    <Result q={q}>{d => {
      const get = (key: string): Row => d.metrics.find((metric: Row) => metric.key === key) || { value: 0, path: root + 'documentos', unit: 'documentos' };
      const status = (d.charts.find((chart: Row) => chart.title === 'Volumes por status')?.rows || []).map((row: Row) => ({ ...row, value: Number(row[unit]) || 0 }));
      const locations = d.charts.find((chart: Row) => chart.title === 'Mercadorias por filial atual')?.rows || [];
      const totals = locationTotals(locations);
      const deadlineRows = d.charts.find((chart: Row) => chart.title === 'Documentos por prazo')?.rows || [];
      const deadlineLabels = ['Vencidos', 'Hoje', 'Amanhã', ...Array.from({ length: 6 }, (_, i) => 'D+' + (i + 2)), 'Após o horizonte', 'Sem prazo'];
      const deadlines = deadlineLabels.map((bucket, index) => {
        const date = index >= 1 && index <= 8 ? offsetDay(d.day, index - 1) : '';
        const label = date ? ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][weekday(date)] + ' ' + shortDay(date) : bucket;
        const query: Record<string, string> = date ? { dueDate: date } : { bucket: index === 0 ? 'overdue' : bucket === 'Sem prazo' ? 'none' : 'other' };
        return { date, label, value: Number(deadlineRows.find((row: Row) => row.label === bucket)?.value) || 0, path: root + 'documentos?filter=open&' + new URLSearchParams(query) };
      });
      const days = planningDays(d.day), fleet: Row[] = filteredTrips.data?.items || [];

      const priorityFleet = fleet.filter(row => row.statusKey !== 'distribution').sort((a,b)=>b.score-a.score || String(a.trip).localeCompare(String(b.trip)));
      const priorities = priorityFleet.filter(row => ['P0', 'P1', 'P2'].includes(row.priority)).slice(0, 3);
      const criticalCount = priorityFleet.filter(row => ['P0', 'P1'].includes(row.priority)).length;
      const priorityPanel = <Result q={filteredTrips}>{()=> <section id="dashboard-prioridades" tabIndex={-1} className="panel ops-priorities" aria-label="Prioridades de hoje">
        <PanelTitle icon={AlertTriangle} title="Prioridades de hoje"><Link className="ops-critical-count" to={root + 'torre?critical=true' + ('&'+tripParams)}>{number(criticalCount)} {criticalCount === 1 ? 'crítica' : 'críticas'}</Link></PanelTitle>
        <ul className="ops-priority-list">{priorities.map(row => {
          const plates = plateList(row);
          const reason = row.reasons?.find((text: string) => !/^\d+ documento\(s\) (vencidos|vencem hoje)$/.test(text));
          const day=filteredTrips.data?.day||d.day;
          const openDeadline=(label:string,overdue:boolean)=>{
            const source=new URLSearchParams(tripParams);
            source.set('trip',row.trip);
            const query=new URLSearchParams({tripQuery:source.toString(),filter:'open',treatmentContext:'true'});
            query.set(overdue?'dueBefore':'dueDate',day);
            setDeadlineList({query:query.toString(),label:label+' · Viagem '+row.trip+(plates.length?' · '+plates.join(' / '):'')});
          };
          return <li key={row.trip} data-priority={row.priority}><div className="priority-trip-card">
            <Link className="priority-vehicle" to={tripPath(row)}><Priority value={row.priority}/><strong>{plates.length > 1 ? 'Carretas' : 'Carreta'} {plates.join(' / ') || 'não informada'}</strong><small>Viagem {row.trip}</small></Link>
            <div className="priority-counts">{[['Vencidos',row.buckets?.overdue?.docs],['Vencem hoje',row.byDate?.[day]?.docs]].map(([label,value])=><button key={label} type="button" aria-haspopup="dialog" onClick={()=>openDeadline(label,label==='Vencidos')}><span>{label}</span><b data-urgent={label==='Vencidos' && Number(value)>0}>{number(value||0)}</b></button>)}</div>
            {reason && <small className="priority-reason">{reason.replace(/(\d+) documento\(s\)/g,(_match:string,n:string)=>n+' '+(n==='1'?'documento':'documentos')).replace(/^1 documento vencem /,'1 documento vence ')}</small>}
          </div></li>;
        })}</ul>
        {!priorities.length && <div className="ops-empty">Nenhuma prioridade calculada na base atual.</div>}
        <Link className="ops-panel-footer" to={root + 'prioridades'}>Ver fila completa<ArrowRight size={15}/></Link>

      </section>}</Result>;
      const tripPanel = <section id="dashboard-viagens" tabIndex={-1} className="panel ops-trips">
        <PanelTitle icon={Truck} title="Viagens da operação"><Link to={towerPath}>Abrir torre<ArrowRight size={15}/></Link></PanelTitle>
        <div className="ops-extra-filters">
          <span>Base Benner · Última importação</span>
          <label>Status do prazo original<select value={reportDeadline} onChange={e=>{
            setReportDeadline(e.target.value);
            setTripFilter(current => current === 'distribution' ? current : 'all');
          }}><option value="">Todos os prazos</option><option value="current">Vencendo hoje ou a vencer</option><option value="today">Vencendo hoje</option><option value="tomorrow">A vencer no próximo dia</option><option value="later">A vencer após amanhã</option><option value="overdue">Vencido ou sem previsão original</option></select></label>
        </div>
        <Result q={filteredTrips} loadingVariant="table">{board=>{
          const stages:Row[]=(board.statusSummary || []).filter((stage:Row)=>stage.count>0);
          return <>
          {board.unloadingSources&&<dl className="ops-unloading-sources" aria-label="Fontes do descarregamento">
            <div><dt>Descarregamento informado pelo Benner<small>No recorte da consulta</small></dt><dd>{board.bennerPublication?number(board.unloadingSources.bennerTrips.length):'—'}</dd></div>
            <div><dt>Descargas iniciadas no portal<small>Em andamento ou pausadas em SSA</small></dt><dd>{number(board.unloadingSources.portalTrips.length)}</dd></div>
          </dl>}
          {!!stages.length && <><div className="ops-stage-bar" role="img" aria-label={'Viagens por etapa. ' + stages.map(stage => stage.label + ' ' + number(stage.count)).join(', ')}>{stages.map(stage => <span key={stage.key} title={stage.label + ': ' + number(stage.count)} style={{ flexGrow: stage.count, background: tripStageColor(stage) }}/>)}</div><div className="ops-stage-legend">{stages.map(stage => <Link to={root + 'torre?statuses=' + encodeURIComponent(stage.key) + '&' + (stage.key === 'distribution' ? planningScope : tripParams)} key={stage.key} style={{ '--trip-color': tripStageColor(stage) } as CSSProperties}><i style={{ background: tripStageColor(stage) }}/>{stage.label}<b>{number(stage.count)}</b></Link>)}</div></>}
        <DashboardTripBoard key={tripParams.toString()} rows={board.tableItems || board.items || []} statuses={board.statusOptions || []}
          counts={board.counts || {}} days={days} scope={planningScope.toString()} blocks={showTripBlocks} filter={tripFilter} onFilter={setTripFilter}
          onToggleBlocks={() => setShowTripBlocks(current => !current)}/></>;}}</Result>
      </section>;
      return <>
        <div className="ops-freshness">
          {[
            { label: d.stale ? 'Benner desatualizado' : 'Referência Benner', stale: d.stale, time: d.referenceAt },
            { label: d.trackingStale ? 'Apisul desatualizado' : 'Captura Apisul', stale: d.trackingStale, time: d.lastSync },
          ].map(({label, stale, time}) => <span className={'ops-source-status'+(stale?' is-stale':'')} key={label}>
            {stale ? <AlertTriangle size={15} aria-hidden="true"/> : <Activity size={15} aria-hidden="true"/>}
            <span><b>{label}</b> · {stamp(time)}</span>
          </span>)}
          <Link to={integrationsPath}>Ver integrações<ArrowRight size={15}/></Link>
        </div>
        <section className="ops-summary" aria-label="Planejamento de prazos">
          <div className="ops-metrics">{[
            { key: 'overdue', label: 'Documentos vencidos', icon: FileText, tone: 'critical' },
            { key: 'today', label: (days[0].label === 'Hoje' ? 'Vencem hoje' : days[0].label) + ' · ' + shortDay(d.day), icon: CalendarDays, tone: 'warning' },
            { key: 'tomorrow', label: (days[1].label === 'Amanhã' ? 'Vencem amanhã' : days[1].label) + ' · ' + shortDay(offsetDay(d.day, 1)), icon: CalendarDays, tone: 'info' },
            { key: 'open', label: 'Documentos em aberto', icon: Package, tone: 'neutral' },
          ].map(({ key, label, icon: Icon, tone }) => <Link className={'panel ops-metric ' + tone} to={key === 'today' || key === 'tomorrow' ? root + 'documentos?' + new URLSearchParams({filter:'open',dueDate:offsetDay(d.day,key === 'today' ? 0 : 1)}) : get(key).path} key={key} title={label + ' · Referência ' + stamp(d.referenceAt)}><span className="ops-metric-icon"><Icon size={23} aria-hidden="true"/></span><span className="ops-metric-copy"><span>{label}</span><strong key={String(get(key).value)}>{number(get(key).value)}</strong></span><ArrowRight className="ops-metric-arrow" size={16} aria-hidden="true"/></Link>)}</div>
          <div className="ops-secondary-totals">{[
            ['volumes', 'Volumes', Package], ['cte', 'CT-es', FileText], ['rps', 'RPS', FileText], ['noDeadline', 'Sem prazo', CalendarDays],
          ].map(([key, label, Icon]) => { const Symbol = Icon as typeof Package; return <Link key={String(key)} to={get(String(key)).path}><Symbol size={17} aria-hidden="true"/><span>{String(label)} <strong>{number(get(String(key)).value)}</strong></span></Link>; })}
          {days.filter(day => day.offset > 1).map(day => <Link className="ops-monday" key={day.date} to={root + 'documentos?' + new URLSearchParams({ filter: 'open', dueDate: day.date })}><CalendarDays size={17}/><span>{day.label} {shortDay(day.date)} <strong>{number(deadlines.find(row => row.date === day.date)?.value || 0)}</strong></span></Link>)}</div>
        </section>
        <nav className="ops-section-links" aria-label="Seções do dashboard">
          <a href="#dashboard-viagens"><Truck size={16} aria-hidden="true"/>Viagens</a>
          <a href="#dashboard-rastreamento"><MapPin size={16} aria-hidden="true"/>Rastreamento</a>
          {filteredTrips.data && <a href="#dashboard-prioridades"><AlertTriangle size={16} aria-hidden="true"/>Prioridades</a>}
        </nav>
        <div className="ops-analytics-grid">
          <section className="benner-summary" aria-label="Documentos por localização Benner">
            {[
              { label: 'Documentos em SSA', value: totals.inSsa, path: root + 'documentos?filter=ssa', Icon: MapPin },
              { label: 'Outras filiais', value: totals.outside, path: root + 'documentos?filter=otherBranch', Icon: Warehouse },
            ].map(({ label, value, path, Icon }) => <Link key={label} to={path}>
              <Icon size={23} aria-hidden="true"/><span>{label}<strong>{number(value)}</strong></span>
              <small>{totals.positionTotal ? percent.format(value / totals.positionTotal) : '—'}</small>
            </Link>)}
          </section>
          <section className="panel ops-status"><PanelTitle icon={Activity} title={unit === 'documents' ? 'Documentos por status' : 'Volumes por status'}><div className="ops-segment" aria-label="Unidade dos indicadores"><button type="button" aria-pressed={unit === 'documents'} onClick={() => setUnit('documents')}>Documentos</button><button type="button" aria-pressed={unit === 'volumes'} onClick={() => setUnit('volumes')}>Volumes</button></div></PanelTitle>
            {status.length ? <StatusRanking rows={status} total={status.reduce((sum: number, row: Row) => sum + row.value, 0)} unit={unit}/> : <div className="ops-empty"><FileText size={25}/><span>Importe a base Benner para visualizar os status.</span></div>}
          </section>
          <BranchLocations rows={locations} totals={totals}/>
          <DeadlineChart rows={deadlines}/>
        </div>
        <div className="ops-main-grid">
          {tripPanel}
          <TrackingOverview trips={d.fleet?.tableItems || []} q={tracking} page={trackingPage} setPage={setTrackingPage}/>
        </div>
        <div className="ops-support-grid">
          {priorityPanel}
          {deadlineList&&<DocumentDrawer query={new URLSearchParams(deadlineList.query)} title={deadlineList.label} close={()=>setDeadlineList(null)}/>}
          <div className="ops-support-side"><section className="panel ops-appointments"><PanelTitle icon={CalendarDays} title="Agendamentos"/>
            <Link className="ops-appointment-primary" to={get('scheduling').path}><span><strong>{number(get('scheduling').value)}</strong><span>Documentos a conferir</span></span><ChevronRight size={17} aria-hidden="true"/></Link>
            <div className="ops-appointment-secondary"><Link to={get('appointments').path}><strong>{number(get('appointments').value)}</strong>Agendamentos confirmados</Link><Link to={get('v_scheduled').path}><strong>{number(get('v_scheduled').value)}</strong>Volumes agendados</Link></div><Link className="ops-panel-footer" to={root+'agendamentos'}>Conferir agenda<ArrowRight size={15}/></Link>
          </section><section className="panel"><div className="ops-other-pending"><h3>Outras pendências</h3>{[['noDeadline', 'documentos sem prazo'], ['changed', 'previsões alteradas']].map(([key, label]) => <Link to={get(key).path} key={key}><FileText size={15}/><span><b>{number(get(key).value)}</b> {label}</span><ChevronRight size={15}/></Link>)}</div></section></div>
        </div>

      </>;
    }}</Result>
  </div>;
}
