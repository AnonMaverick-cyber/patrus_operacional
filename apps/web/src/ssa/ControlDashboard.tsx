import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Activity, AlertTriangle, ArrowRight, CalendarDays, ChevronDown, ChevronRight, FileText, ListFilter, FileSpreadsheet, MapPin, Monitor, MoreVertical, Package, RefreshCw, Search, Truck, Warehouse } from 'lucide-react';
import { can, number } from '../api';
import { useMediaQuery } from '../layout/useMediaQuery';
import { Imports } from './Imports';
import { Button, Modal, useFeedback } from '../ui';
import { usePortal } from '../App';
import { Bucket, Pager, dayLabel, display, Result, root, stamp, useRead, type Row } from './common';
import { ArrivalCell, FinalDistanceCell, LocationCell } from './TowerVisuals';
import { offsetDay, planningDays, shortDay, weekday } from './tower-dates';
import { OfflineTrackingMap } from './OfflineTrackingMap';
import './tower-location.css';
import './dashboard-planning.css';

const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
const colors = ['var(--red)', 'var(--orange)', 'var(--info)', '#0891B2', '#7C3AED', '#15803D', '#BE185D', '#475569', '#A16207', '#0F766E', '#4F46E5', '#9A3412'];
const priorityLabels: Record<string, string> = { P0: 'Crítica', P1: 'Alta', P2: 'Atenção', P3: 'Normal', P4: 'Baixa' };
const stageLabels: Record<string, string> = { arrived: 'No pátio', assigned: 'Doca atribuída', positioned: 'Posicionada', unloading: 'Em descarregamento', paused: 'Pausada', finished: 'Aguardando conferência', checking: 'Em conferência', released: 'Liberada' };
const trackingScopes: Record<string, string> = { destination: 'Destino final', next_stop: 'Próxima parada', unknown: 'Destino a confirmar' };
const tripPath = (row: Row) => root + 'viagens/' + encodeURIComponent(row.trip);
const plateList = (row: Row) => [...new Set([row.trailer1 || row.trailer, row.trailer2].filter(Boolean))] as string[];
const priorityClass = (priority: string) => priority || 'unknown';

function PanelTitle({ icon: Icon, title, children }: { icon: typeof Activity; title: string; children?: ReactNode }) {
  return <div className="ops-panel-title"><h2><Icon size={18} aria-hidden="true"/>{title}</h2>{children}</div>;
}

function PlateLabels({ row }: { row: Row }) {
  const plates = plateList(row);
  return <span className="ops-plates" aria-label="Placas das carretas">{plates.length ? plates.map((plate, index) =>
    <span key={plate}><span>{plates.length > 1 ? 'Carreta ' + (index + 1) : 'Carreta'}</span><b>{plate}</b></span>
  ) : <span className="ops-muted">Carreta não informada</span>}</span>;
}

function Priority({ value }: { value: string }) {
  return <span className={'ops-priority ' + priorityClass(value)}>{value || '—'}{priorityLabels[value] && ' · ' + priorityLabels[value]}</span>;
}

type DocumentSelection = { query: string; label: string };

function documentType(type: string) {
  if (type === 'CT-e') return 'Conhecimento de Transporte Eletrônico';
  if (type === 'RPS') return 'Recibo Provisório de Serviços';
  return type || 'Tipo não informado';
}

function PopupDocumentDetails({ doc }: { doc: Row }) {
  const query = useRead('documents/' + encodeURIComponent(doc.id));
  return <Result q={query}>{data => <dl className="ops-document-fields">
    {(data.fields || []).filter((field: Row) => field.value != null && field.value !== '').map((field: Row) =>
      <div key={field.column}><dt>{field.label}</dt><dd>{display(field.value)}</dd></div>)}
  </dl>}</Result>;
}

function DocumentPopup({ selection, onClose }: { selection: DocumentSelection; onClose: () => void }) {
  const [page, setPage] = useState(1);
  const [selected, select] = useState<Row | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (selected) back.current?.focus();
    else opener.current?.focus();
  }, [selected]);
  const query = useRead('documents?' + selection.query + '&pageSize=12&page=' + page);
  return <Modal wide title={selected ? [selected.type, selected.number].filter(Boolean).join(' ') : 'Documentos em aberto'} subtitle={selected ? documentType(selected.type) : selection.label} onClose={onClose}>
    {selected && <><button type="button" className="ops-doc-back" ref={back} onClick={() => select(null)}>← Voltar à lista</button>
      <PopupDocumentDetails doc={selected}/></>}
    <div hidden={!!selected}><Result q={query}>{data => <>
      {data.items.length ? <ul className="ops-document-cards">{data.items.map((doc: Row) => <li key={doc.id}>
        <header><strong><FileText size={16} aria-hidden="true"/> {doc.type} {doc.number}</strong><Bucket v={doc.bucket}/></header>
        <p>{documentType(doc.type)}</p>
        <dl>{Object.entries({'Status': doc.status, 'Previsão': dayLabel(doc.due), 'Volumes': number(doc.volumes), 'Prioridade': priorityLabels[doc.priority], 'Destino': doc.city, 'Viagem': doc.trip}).map(([label, value]) =>
          <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>)}</dl>
        <button type="button" className="ops-doc-open" aria-label={'Ver detalhes de ' + [doc.type, doc.number].filter(Boolean).join(' ')} onClick={event => { opener.current = event.currentTarget; select(doc); }}>Ver detalhes <ArrowRight size={15}/></button>
      </li>)}</ul> : <p>Nenhum documento em aberto para esta seleção.</p>}
      <Pager page={page} size={data.pageSize || 12} total={data.total} set={setPage}/>
    </>}</Result></div>
  </Modal>;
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
        <div className="benner-ring" role="img" aria-label={'Distribuição dos ' + number(total) + ' ' + unitLabel + ' por status. ' + slices.map(item => item.label + ': ' + number(item.value) + ' (' + percent.format(total ? item.value / total : 0) + ')').join('. ')} style={{ background: total ? 'conic-gradient(' + stops.join(',') + ')' : 'var(--soft)' }}>
          <span><strong>{number(total)}</strong></span>
        </div>
        <div><h3>Participação por status · {unitLabel}</h3>{leaders.map(item => <button type="button" aria-haspopup="dialog" key={item.query} onClick={() => setDocuments(item)} className="benner-share" aria-label={'Ver documentos: ' + item.label}><span><i aria-hidden="true" style={{ background: item.color }}/>{item.label}</span>
          <strong>{percent.format(total ? item.value / total : 0)}</strong></button>)}</div>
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
function TripDetails({ row, scope }: { row: Row; scope: string }) {
  return <dl className="ops-trip-details fleet-more">
    <div><dt>Carretas</dt><dd>{plateList(row).join(' / ') || 'Não informadas'}</dd></div>
    <div><dt>Cavalo</dt><dd>{row.tractor || 'Não informado'}</dd></div>
    <div><dt>Volumes</dt><dd>{number(row.volumes)}</dd></div>
    <div><dt>Documentos</dt><dd><Link to={root + 'documentos?trip=' + encodeURIComponent(row.trip) + (scope ? '&'+scope : '')}>{number(row.docs)}</Link></dd></div>
    <div><dt>Localização</dt><dd><LocationCell row={row}/></dd></div>
    <div><dt>Previsão</dt><dd><ArrivalCell row={row}/></dd></div>
    {row.statusKey === 'transfer' && <div><dt>Km até SSA</dt><dd><FinalDistanceCell row={row}/></dd></div>}
    {row.reconciliationLabel && <div><dt>Conciliação</dt><dd>{row.reconciliationLabel}</dd></div>}
    <Link className="ops-detail-link" to={tripPath(row)}>Abrir viagem completa<ArrowRight size={15}/></Link>
  </dl>;
}

function DashboardTripBoard({ rows, statuses, days, counts, scope }: { scope:string; rows: Row[]; statuses: Row[]; days: ReturnType<typeof planningDays>; counts: Record<string, number> }) {
  const mobile = useMediaQuery('(max-width: 720px)');
  const [search, setSearch] = useState(''), [filter, setFilter] = useState('all'), [showFilters, setShowFilters] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const term = search.trim().toLocaleLowerCase('pt-BR');
  const visible = rows.filter(row => (filter === 'all' || (filter === 'critical' ? ['P0', 'P1'].includes(row.priority) : row.statusKey === filter)) &&
    [row.trip, row.line, row.trailer1, row.trailer2, row.tractor].some(value => String(value || '').toLocaleLowerCase('pt-BR').includes(term)));
  const dailyTotals = days.map(day => visible.reduce((sum, row) => sum + Number(row.byDate?.[day.date]?.docs || 0), 0));
  const tripTotal = (row: Row) => days.reduce((sum, day) => sum + Number(row.byDate?.[day.date]?.docs || 0), 0);
  const periodTotal = dailyTotals.reduce((sum, count) => sum + count, 0);
  const choose = (value: string) => { setFilter(value); setExpanded(null); };
  const [documents, setDocuments] = useState<DocumentSelection | null>(null);
  const dateButton = (row: Row, day: typeof days[number]) => {
    const count = row.byDate?.[day.date]?.docs || 0;
    if (!count) return <span>0</span>;
    const label = 'Viagem ' + row.trip + ' · ' + dayLabel(day.date);
    const params = new URLSearchParams(scope);
    params.set('trip', row.trip);
    params.set('filter', 'open');
    params.set('dueDate', day.date);
    return <button type="button" className="has-docs" aria-haspopup="dialog" aria-label={'Ver documentos · ' + label}
      onClick={() => setDocuments({ label, query: params.toString() })}>{number(count)}<span className="ops-docs-unit"> docs.</span></button>;
  };
  const statusFor = (row: Row) => statuses.find(status => status.key === row.statusKey);
  const state = (row: Row) => <span className="ops-trip-state"><i aria-hidden="true"/>{statusFor(row)?.label || row.status || 'Sem posição'}</span>;
  return <div className="ops-trip-board" role="region" aria-label="Viagens da operação">
    {documents && <DocumentPopup selection={documents} onClose={() => setDocuments(null)}/>}
    <div className="ops-fleet-tools">
      <label className="ops-search"><Search size={16} aria-hidden="true"/><input type="search" aria-label="Buscar viagem" placeholder="Viagem, linha ou placa da carreta" value={search} onChange={event => setSearch(event.target.value)}/></label>
      <div className="ops-fleet-filters">
        <button type="button" aria-pressed={filter === 'all'} onClick={() => choose('all')}>Todas <b>{number(counts.all ?? rows.length)}</b></button>
        <button type="button" aria-pressed={filter === 'critical'} onClick={() => choose('critical')}>Críticas <b>{number(counts.critical ?? rows.filter(row => ['P0', 'P1'].includes(row.priority)).length)}</b></button>
        <button type="button" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}><ListFilter size={16}/>Filtros{!['all', 'critical'].includes(filter) && <span className="ops-filter-dot" aria-label="Filtro de etapa ativo"/>}</button>
      </div>
    </div>
    {showFilters && <div className="ops-extra-filters"><label>Etapa da viagem<select aria-label="Filtrar etapa da viagem" value={filter} onChange={event => choose(event.target.value)}>
      <option value="all">Todas as etapas</option><option value="critical">Somente críticas</option>
      {statuses.filter(status => !['all', 'critical'].includes(status.key)).map(status => <option key={status.key} value={status.key}>{status.label}</option>)}
    </select></label><button type="button" className="ops-text-button" onClick={() => { choose('all'); setSearch(''); }}>Limpar filtros</button></div>}
    {!visible.length ? <div className="ops-empty"><Search size={24}/><span>{rows.length ? 'Nenhuma viagem corresponde à busca.' : 'Nenhuma viagem na consulta atual.'}</span>{rows.length > 0 && <button className="ops-text-button" onClick={() => { choose('all'); setSearch(''); }}>Limpar busca e filtros</button>}</div> : mobile ?
      <ul className="ops-mobile-trips" aria-label="Cartões de viagens">{visible.map(row => <li key={row.trip} className="ops-mobile-trip" style={{ '--trip-color': statusFor(row)?.color || 'var(--muted)' } as CSSProperties}>
        <div className="ops-mobile-trip-heading"><div><Link to={tripPath(row)}><strong>{row.trip}</strong></Link><small>{row.line || 'Linha não informada'}</small></div><Priority value={row.priority}/></div>
        <PlateLabels row={row}/>{state(row)}
        <div className="ops-mobile-dates">{days.map(day => <div key={day.date} className={day.offset === 1 ? 'is-tomorrow' : ''}><span><CalendarDays size={15}/>{day.label} <small>{shortDay(day.date)}</small></span>{dateButton(row, day)}</div>)}<div className="ops-row-sum"><span>Total</span><strong>{number(tripTotal(row))}</strong></div></div>
        <button className="ops-details-button" type="button" aria-expanded={expanded === row.trip} aria-label={(expanded === row.trip ? 'Recolher' : 'Ver') + ' detalhes da viagem ' + row.trip} onClick={() => setExpanded(expanded === row.trip ? null : row.trip)}>{expanded === row.trip ? 'Recolher detalhes' : 'Ver detalhes'}<ChevronDown size={16}/></button>
        {expanded === row.trip && <TripDetails row={row} scope={scope}/>}
      </li>)}</ul> :
      <div className="ops-ledger-wrap" role="region" aria-label="Tabela de viagens" tabIndex={0}><table className="ops-ledger" aria-label="Documentos em aberto por viagem e vencimento">
        <thead><tr><th scope="col">Viagem / rota</th><th scope="col">Carreta</th><th scope="col">Situação</th><th scope="col">Prioridade</th>{days.map(day => <th scope="col" key={day.date} className={'ops-date-column' + (day.offset === 1 ? ' is-tomorrow' : '')}>{day.label}<small>{shortDay(day.date)}</small></th>)}<th scope="col" className="ops-row-sum">Total</th><th scope="col"><span className="sr-only">Detalhes</span></th></tr></thead>
        <tbody>{visible.map(row => <Fragment key={row.trip}><tr style={{ '--trip-color': statusFor(row)?.color || 'var(--muted)' } as CSSProperties}>
          <th scope="row"><Link to={tripPath(row)}>{row.trip}</Link><small>{row.line || 'Linha não informada'}</small></th>
          <td className="ops-plate-cell">{plateList(row).length ? plateList(row).map((plate, index) => <span key={plate}><b>{plate}</b>{plateList(row).length > 1 && <small>Carreta {index + 1}</small>}</span>) : <span className="ops-muted">Não informada</span>}</td>
          <td>{state(row)}</td><td><Priority value={row.priority}/></td>
          {days.map(day => <td className={'ops-date-column' + (day.offset === 1 ? ' is-tomorrow' : '')} key={day.date}>{dateButton(row, day)}</td>)}
          <td className="ops-row-sum">{number(tripTotal(row))}</td>
          <td><button className="ops-row-toggle" type="button" aria-expanded={expanded === row.trip} aria-label={(expanded === row.trip ? 'Recolher' : 'Ver') + ' detalhes da viagem ' + row.trip} onClick={() => setExpanded(expanded === row.trip ? null : row.trip)}><ChevronRight size={17}/></button></td>
        </tr>{expanded === row.trip && <tr><td colSpan={days.length + 6}><TripDetails row={row} scope={scope}/></td></tr>}</Fragment>)}</tbody>
        <tfoot><tr><th scope="row" colSpan={4}>Total geral</th>
          {days.map((day,index) => <td className="ops-date-column" key={day.date}>{number(dailyTotals[index])}</td>)}<td className="ops-row-sum">{number(periodTotal)}</td><td/>
        </tr></tfoot>
      </table></div>}
    {(mobile || !visible.length) && <div className="ops-mobile-sum"><strong>Total nos dias exibidos · {number(periodTotal)} docs.</strong>
      {days.map((day,index) => <span key={day.date}>{day.label} {shortDay(day.date)} <b>{number(dailyTotals[index])}</b></span>)}
    </div>}
    <p className="ops-trip-count" role="status">{number(visible.length)} de {number(rows.length)} viagens</p>
  </div>;
}

const routeCode = (value?: string) => value?.match(/[-–—]\s*([A-Z0-9]{2,5})$/)?.[1] || value || 'Não informado';
function TrackedTrip({ row }: { row: Row }) {
  const scope = trackingScopes[row.distanceScope] || trackingScopes.unknown;
  return <li className="ops-tracked-trip"><details>
    <summary><Truck size={20} aria-hidden="true"/><div className="ops-tracked-route"><strong>{routeCode(row.origin)} → {routeCode(row.destination)}</strong><span title={row.location}>{row.location || 'Localização não informada'}</span><PlateLabels row={row}/></div>
      <div className="ops-tracked-timing"><strong>{row.distanceKm == null ? 'Distância indisponível' : number(row.distanceKm) + ' km'}</strong><small>{scope}</small><span>{row.eta ? stamp(row.eta) : 'Previsão indisponível'}</span></div>
      <ChevronDown className="ops-tracked-chevron" size={17}/><span className="ops-tracked-meta">GPS: {stamp(row.observedAt)}</span>
      {!!row.alerts?.length && <span className="ops-tracked-warning"><AlertTriangle size={13}/>{row.alerts[0]}{row.alerts.length > 1 && ' +' + (row.alerts.length - 1)}</span>}
    </summary>
    <dl className="ops-tracked-fields">
      <div><dt>Viagem</dt><dd>{row.trip}</dd></div><div><dt>Cavalo</dt><dd>{row.tractor || 'Não informado'}</dd></div>
      <div><dt>Motorista</dt><dd>{row.driver || 'Não informado'}</dd></div><div><dt>Origem</dt><dd>{row.origin || 'Não informada'}</dd></div>
      <div><dt>Destino</dt><dd>{row.destination || 'Não informado'}</dd></div><div><dt>Localização completa</dt><dd>{row.location || 'Não informada'}</dd></div>
      <div><dt>Previsão de chegada</dt><dd>{stamp(row.eta)} · {trackingScopes[row.etaScope] || trackingScopes.unknown}</dd></div>
      {row.nextStop && <div><dt>Próxima parada</dt><dd>{row.nextStop}</dd></div>}{row.departedAt && <div><dt>Saída</dt><dd>{stamp(row.departedAt)}</dd></div>}
      {row.progress != null && <div><dt>Progresso informado</dt><dd>{number(row.progress)}%</dd></div>}
      {row.latitude != null && row.longitude != null && <div><dt>Coordenadas</dt><dd>{row.latitude}, {row.longitude}</dd></div>}
      {!!row.alerts?.length && <div><dt>Alertas</dt><dd>{row.alerts.join(' · ')}</dd></div>}
    </dl><Link className="ops-panel-footer" to={row.linkedTrip ? root + 'viagens/' + encodeURIComponent(row.linkedTrip) : root + 'apisul?q=' + encodeURIComponent(row.trip)}>Abrir detalhes de {row.tractor || row.trip}<ArrowRight size={15}/></Link>
  </details></li>;
}

function TrackingOverview({ q, page, setPage }: { q: ReturnType<typeof useRead<Row>>; page: number; setPage: (page: number) => void }) {
  const [showMap, setShowMap] = useState(false);
  return <section className="panel ops-tracking ct-tracking"><PanelTitle icon={MapPin} title="Rastreamento Apisul"><button className="ops-text-button" type="button" aria-expanded={showMap} onClick={() => setShowMap(!showMap)}><MapPin size={15}/>{showMap ? 'Recolher mapa' : 'Ver mapa das posições'}</button></PanelTitle>
    <Result q={q}>{d => <>
      {d.apisul?.stale && <p className="ops-tracking-stale" role="status"><AlertTriangle size={15}/>{d.apisul.label}{d.apisulLast && ' · Captura válida: ' + stamp(d.apisulLast)}</p>}
      <p className="ops-tracking-count">{number(d.rows.length)} {d.rows.length === 1 ? 'viagem rastreada' : 'viagens rastreadas'}{(d.hasMore || page > 1) && ' · Página ' + page}</p>
      {showMap && <OfflineTrackingMap rows={d.rows} source={d.last?.source} capturedAt={d.last?.capturedAt}/>}
      {d.rows.length ? <ul className="ops-tracked-list" aria-label="Viagens rastreadas">{d.rows.map((row: Row) => <TrackedTrip key={row.id || row.trip} row={row}/>)}</ul> : <div className="ops-empty">Nenhuma viagem rastreada nesta consulta.</div>}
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
    <div className="ops-deadline-bars" role="group" aria-label="Documentos por data de vencimento">{future.map((row, index) => <Link key={row.date} to={row.path} aria-label={row.label + ': ' + number(row.value) + ' documentos'} title={row.label + ' · ' + number(row.value) + ' documentos'}>
      <span className="ops-deadline-number">{number(row.value)}</span><span className="ops-deadline-track"><i style={{ '--bar-height': row.value / max * 100 + '%', '--bar-color': index === 0 ? 'var(--red)' : 'var(--info)', '--bar-delay': index * 35 + 'ms' } as CSSProperties}/></span><span>{shortDay(row.date)}</span>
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
  const q = useRead('dashboard'), yard = useRead('yard', true, 15000);
  const [unit, setUnit] = useState<'documents' | 'volumes'>('documents');
  const [reportDeadline,setReportDeadline]=useState('');
  const tripParams=new URLSearchParams({importScope:'latest'});
  if(reportDeadline)tripParams.set('reportDeadline',reportDeadline);
  const towerPath=root+'torre?'+tripParams;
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
    const sections = dashboard.current.querySelectorAll(':scope > .ops-summary, .ops-analytics-grid > section, .ops-main-grid > section, .ops-support-grid > section');
    sections.forEach(section => {
      if (!section.classList.contains('ops-revealed')) observer.observe(section);
    });
    return () => observer.disconnect();
  }, [animateSections, q.isPending, filteredTrips.isPending]);
  const busy = q.isFetching || yard.isFetching || tracking.isFetching || filteredTrips.isFetching;
  const { toast } = useFeedback();
  const [importOpen,setImportOpen] = useState(false);
  async function refreshDashboard() {
    const results = await Promise.allSettled([q.refetch(), filteredTrips.refetch(), yard.refetch(), tracking.refetch()]);
    const failed = results.some(result => result.status === 'rejected' || result.value.isError);
    toast(failed ? 'Falha ao atualizar o painel. Confira as seções e tente novamente.' : 'Painel atualizado.', failed);
  }
  const integrationsPath = ['ADMIN', 'SUPERADMIN'].includes(user.role) ? root + 'saude' : root + 'apisul';
  return <div ref={dashboard} className="ct-dashboard ops-dashboard">
    <div className="ops-heading"><div><h1>Dashboard operacional</h1><p>Salvador · SSA{q.dataUpdatedAt ? '  |  Consulta: ' + stamp(new Date(q.dataUpdatedAt).toISOString()) : ' · Carregando a operação…'}</p></div><div className="ops-heading-actions">
      <Link className="button" to={root + 'tv'}><Monitor size={18} aria-hidden="true"/>Tela de TV</Link>
      {can(user, 'operational', 'import') && <button type="button" className="button secondary ops-import" onClick={()=>setImportOpen(true)}><FileSpreadsheet size={16} aria-hidden="true"/>Importar planilha</button>}
      <Button variant="secondary" busy={busy} onClick={refreshDashboard}> {busy ? null : <RefreshCw size={16} aria-hidden="true"/>}Atualizar</Button>
      <Link className="button secondary ops-open-tower" to={towerPath}><Truck size={16}/>Abrir torre</Link>
      {isMobile ? <DashboardMoreActions towerPath={towerPath}/> : <Link className="button secondary" to={root + 'relatorios'}><FileText size={16}/>Relatórios</Link>}
    </div></div>
    {importOpen && can(user, 'operational', 'import') && <Modal title="Importar planilha" onClose={()=>setImportOpen(false)}><Imports embedded/></Modal>}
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

      const priorityFleet = [...fleet].sort((a,b)=>b.score-a.score || String(a.trip).localeCompare(String(b.trip)));
      const priorities = priorityFleet.filter(row => ['P0', 'P1', 'P2'].includes(row.priority)).slice(0, 3);
      const criticalCount = Number(filteredTrips.data?.counts?.critical) || 0;
      const priorityPanel = <Result q={filteredTrips}>{()=> <section className="panel ops-priorities" aria-label="Prioridades de hoje">
        <PanelTitle icon={AlertTriangle} title="Prioridades de hoje"><Link className="ops-critical-count" to={root + 'torre?critical=true' + ('&'+tripParams)}>{number(criticalCount)} {criticalCount === 1 ? 'crítica' : 'críticas'}</Link></PanelTitle>
        <ul className="ops-priority-list">{priorities.map(row => {
          const plates = plateList(row);
          const reason = row.reasons?.find((text: string) => !/^\d+ documento\(s\) (vencidos|vencem hoje)$/.test(text));
          return <li key={row.trip} data-priority={row.priority}><Link to={tripPath(row)}>
            <Priority value={row.priority}/>
            <strong>{plates.length > 1 ? 'Carretas' : 'Carreta'} {plates.join(' / ') || 'não informada'}</strong>
            <small>Viagem {row.trip}</small><ChevronRight size={17} aria-hidden="true"/>
            <div className="priority-deadlines"><span>Docs. vencidos <b>{number(row.buckets?.overdue?.docs || 0)}</b></span><span>Vencem hoje <b>{number(row.byDate?.[d.day]?.docs || 0)}</b></span></div>
            {reason && <small>{reason}</small>}
          </Link></li>;
        })}</ul>
        {!priorities.length && <div className="ops-empty">Nenhuma prioridade calculada na base atual.</div>}
        <Link className="ops-panel-footer" to={root + 'prioridades'}>Ver fila completa<ArrowRight size={15}/></Link>
        <div className="ops-other-pending"><h3>Outras pendências</h3>{[['noDeadline', 'documentos sem prazo'], ['changed', 'previsões alteradas']].map(([key, label]) => <Link to={get(key).path} key={key}><FileText size={15}/><span><b>{number(get(key).value)}</b> {label}</span><ChevronRight size={15}/></Link>)}</div>
      </section>}</Result>;
      const tripPanel = <section className="panel ops-trips">
        <PanelTitle icon={Truck} title="Viagens da operação"><Link to={towerPath}>Abrir torre<ArrowRight size={15}/></Link></PanelTitle>
        <div className="ops-extra-filters">
          <span>Base Benner · Última importação</span>
          <label>Status do prazo original<select value={reportDeadline} onChange={e=>setReportDeadline(e.target.value)}><option value="">Todos os prazos</option><option value="current">Vencendo hoje ou a vencer</option><option value="today">Vencendo hoje</option><option value="tomorrow">A vencer no próximo dia</option><option value="later">A vencer após amanhã</option><option value="overdue">Vencido ou sem previsão original</option></select></label>
        </div>
        <Result q={filteredTrips} loadingVariant="table">{board=>{
          const stages:Row[]=(board.statusSummary || []).filter((stage:Row)=>stage.count>0);
          return <>{!!stages.length && <><div className="ops-stage-bar" role="img" aria-label={'Viagens por etapa. ' + stages.map(stage => stage.label + ' ' + number(stage.count)).join(', ')}>{stages.map(stage => <span key={stage.key} title={stage.label + ': ' + number(stage.count)} style={{ flexGrow: stage.count, background: stage.color }}/>)}</div><div className="ops-stage-legend">{stages.map(stage => <Link to={root + 'torre?statuses=' + encodeURIComponent(stage.key) + ('&'+tripParams)} key={stage.key} style={{ '--trip-color': stage.color } as CSSProperties}><i style={{ background: stage.color }}/>{stage.label}<b>{number(stage.count)}</b></Link>)}</div></>}
        <DashboardTripBoard key={tripParams.toString()} rows={board.tableItems || board.items || []} statuses={board.statusOptions || []} counts={board.counts || {}} days={days} scope={tripParams.toString()}/></>;}}</Result>
      </section>;
      return <>
        <div className={'ops-freshness' + (d.stale || d.trackingStale ? ' is-stale' : '')}>
          {d.stale || d.trackingStale ? <AlertTriangle size={17} aria-hidden="true"/> : <Activity size={17} aria-hidden="true"/>}
          <span><b>{d.stale ? 'Benner desatualizado' : 'Referência Benner'}</b> · {stamp(d.referenceAt)}</span><span><b>{d.trackingStale ? 'Apisul desatualizado' : 'Captura Apisul'}</b> · {stamp(d.lastSync)}</span><Link to={integrationsPath}>Ver integrações<ArrowRight size={15}/></Link>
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
        <div className="ops-analytics-grid">
          <section className="benner-summary" aria-label="Consulta de documentos Benner">
            {[
              { label: 'Documentos na consulta', value: Number(get('open').value), path: get('open').path, Icon: FileText },
              { label: 'Documentos em SSA', value: totals.inSsa, path: root + 'documentos?filter=ssa', Icon: MapPin },
              { label: 'Outras filiais', value: totals.outside, path: root + 'documentos?filter=otherBranch', Icon: Warehouse },
            ].map(({ label, value, path, Icon }, index) => <Link key={label} to={path}>
              <Icon size={23} aria-hidden="true"/><span>{label}<strong>{number(value)}</strong></span>
              {index > 0 && <small>{totals.positionTotal ? percent.format(value / totals.positionTotal) : '—'}</small>}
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
          <TrackingOverview q={tracking} page={trackingPage} setPage={setTrackingPage}/>
        </div>
        <div className="ops-support-grid">
          {priorityPanel}
          <section className="panel ops-appointments"><PanelTitle icon={CalendarDays} title="Agendamentos"/><Link className="ops-appointment-primary" to={get('scheduling').path}><CalendarDays size={25}/><span><strong key={String(get('scheduling').value)}>{number(get('scheduling').value)}</strong><span>A conferir</span></span></Link>
            <div className="ops-appointment-secondary"><Link to={get('appointments').path}>{number(get('appointments').value)} confirmados</Link><Link to={get('v_scheduled').path}>{number(get('v_scheduled').value)} volumes agendados</Link></div><Link className="ops-panel-footer" to={root + 'agendamentos'}>Conferir agenda<ArrowRight size={15}/></Link>
          </section>
          <section className="panel ops-docks"><PanelTitle icon={Warehouse} title="Docas"/><Result q={yard}>{y => y.docks.length ? <div className="ops-dock-list">{y.docks.slice(0, 6).map((dock: Row) => { const session = y.sessions.find((row: Row) => row.trip === dock.trip); return <Link key={dock.id} to={root + 'docas'}><Warehouse size={20}/><span><strong>{dock.name}</strong><small>{dock.trip ? dock.trip + ' · ' + (stageLabels[dock.operation] || dock.operation || dock.status) : dock.status === 'available' ? 'Disponível' : dock.status === 'blocked' ? 'Bloqueada' : 'Indisponível'}</small>{session && <><progress value={session.confirmed} max={Math.max(1, session.expected)}/><small>{number(session.confirmed)} de {number(session.expected)} volumes</small></>}</span></Link>; })}</div> : <div className="ops-empty"><Warehouse size={31}/><span>Nenhuma doca cadastrada.</span><Link className="ops-outline-link" to={root + 'docas'}>Gerenciar docas</Link></div>}</Result>{!!yard.data?.docks?.length && <Link className="ops-panel-footer" to={root + 'docas'}>Gerenciar docas<ArrowRight size={15}/></Link>}</section>
        </div>

      </>;
    }}</Result>
  </div>;
}
