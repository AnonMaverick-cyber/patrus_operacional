import {lazy, useEffect, useState} from 'react';
import {Link, useSearchParams} from 'react-router-dom';
import {ArrowDownLeft, ArrowUpRight, FileText, RefreshCw, Truck} from 'lucide-react';
import {number} from '../api';
import {Button, Field, Modal} from '../ui';
import {Grid, Head, Pager, Result, root, stamp, useFilters, useRead, type Row} from './common';
import './transfers.css';

const IncomingTransfers = lazy(() => import('./TowerTable').then(m => ({default: m.TowerTable})));
const values = (items: string[]) => items.length ? items.join(' · ') : 'Não informado';

function TransferDocuments({trip, close}: {trip: string; close: () => void}) {
  const [page, setPage] = useState(1);
  const q = useRead('transfers/outbound/' + encodeURIComponent(trip) + '/documents?pageSize=10&page=' + page);
  return <Modal title={'Documentos da viagem ' + trip} onClose={close} wide>
    <Result q={q}>{d => <>
      <p>{number(d.total)} documentos vinculados à viagem atual na base Benner.</p>
      <Grid rows={d.items} cols={[
        ['Documento', 'number'], ['Série', 'series'], ['Tipo', 'type'], ['Status', 'status'],
        ['Filial atual', 'branch'], ['Filial de entrega', 'destination'], ['Volumes', 'volumes'],
        ['Referência', row => stamp(row.referenceAt)],
      ]}/>
      <Pager page={page} total={d.total} size={d.pageSize} set={setPage}/>
    </>}</Result>
  </Modal>;
}

function OutboundTransfers() {
  const {params, set, page} = useFilters();
  const urlSearch = params.get('q') || '';
  const [search, setSearch] = useState(urlSearch);
  useEffect(() => setSearch(urlSearch), [urlSearch]);
  useEffect(() => {
    if (search === urlSearch) return;
    const timer = window.setTimeout(() => set('q', search), 250);
    return () => window.clearTimeout(timer);
  }, [search, urlSearch, set]);
  const query = new URLSearchParams({
    q: urlSearch, destination: params.get('destination') || '',
    status: params.get('status') || '', page: String(page), pageSize: '20',
  });
  const q = useRead('transfers/outbound?' + query);
  const [trip, setTrip] = useState('');
  return <>
    <Head title="Transferências saindo de SSA" sub="Viagens com origem SSA identificada na linha da viagem atual.">
      <Link className="btn secondary" to={root+'nao-embarcados'}>Não embarcados aguardando transferência</Link>
      <Button variant="secondary" busy={q.isFetching} onClick={() => void q.refetch()}><RefreshCw size={16}/>Atualizar</Button>
    </Head>
      <div className="outbound-metrics" aria-label="Totais das transferências de saída">
        <article className="panel"><Truck size={20} aria-hidden="true"/><span>Viagens na consulta</span><strong>{q.data ? number(q.data.total) : '—'}</strong></article>
        <article className="panel"><FileText size={20} aria-hidden="true"/><span>Documentos vinculados</span><strong>{q.data ? number(q.data.documents) : '—'}</strong></article>
        <article className="panel"><ArrowUpRight size={20} aria-hidden="true"/><span>Viagens em transferência</span><strong>{q.data ? number(q.data.inTransit) : '—'}</strong></article>
      </div>
      <section className="panel outbound-panel" aria-label="Acompanhamento das saídas de SSA">
        <div className="ssa-toolbar">
          <Field label="Buscar viagem, carreta ou motorista"><input type="search" value={search} onChange={e => setSearch(e.target.value)}/></Field>
          <Field label="Destino da viagem"><select value={params.get('destination') || ''} onChange={e => set('destination', e.target.value)}>
            <option value="">Todos os destinos</option>{[...new Set<string>([params.get('destination') || '', ...q.data?.destinations || []])].filter(Boolean).map(v => <option key={v}>{v}</option>)}
          </select></Field>
          <Field label="Status informado"><select value={params.get('status') || ''} onChange={e => set('status', e.target.value)}>
            <option value="">Todos os status</option>{[...new Set<string>([params.get('status') || '', ...q.data?.statuses || []])].filter(Boolean).map(v => <option key={v}>{v}</option>)}
          </select></Field>
          {(params.get('q') || params.get('destination') || params.get('status')) && <Link className="text-button" to={root + 'transferencias?direction=outbound'}>Limpar filtros</Link>}
        </div>
        <Result q={q}>{d => <>
        <p className="outbound-source">Fonte Benner · Documentos ativos sem entrega informada. Totais limitados aos vínculos presentes na base.</p>
        {d.referenceAt && <p className="outbound-source">Referência {stamp(d.referenceAt)}{d.referenceFrom !== d.referenceAt && ' · Há documentos com referência desde ' + stamp(d.referenceFrom)}</p>}
        {!d.items.length ? <p className="outbound-empty" role="status">Nenhuma viagem de saída encontrada com os filtros selecionados.</p> :
          <div className="table-scroll outbound-table" role="region" aria-label="Viagens saindo de SSA" tabIndex={0}>
            <table role="table"><thead role="rowgroup"><tr role="row">
              {['Viagem / linha', 'Destino', 'Carreta / puxador', 'Motorista', 'Status informado', 'Documentos', 'Referência'].map(label => <th scope="col" role="columnheader" key={label}>{label}</th>)}
            </tr></thead><tbody role="rowgroup">{d.items.map((row: Row) => <tr role="row" key={row.trip}>
              <td role="cell" data-label="Viagem / linha"><strong>{row.trip}</strong><small>{values(row.routes)}</small>{row.documentsWithoutRoute > 0 && <small>{number(row.documentsWithoutRoute)} documentos vinculados sem linha informada</small>}</td>
              <td role="cell" data-label="Destino"><strong>{values(row.destinations)}</strong></td>
              <td role="cell" data-label="Carreta / puxador"><strong>{values([...new Set<string>([...row.trailers1, ...row.trailers2])])}</strong><small>Puxador {values(row.tractors)}</small></td>
              <td role="cell" data-label="Motorista">{values(row.drivers)}</td>
              <td role="cell" data-label="Status informado"><span className={'outbound-status' + (row.statuses.includes('Em Transferência') ? ' transit' : '')}>{values(row.statuses)}</span>{row.inconsistent && <small className="outbound-warning">Conferir composição e linha da viagem</small>}</td>
              <td role="cell" data-label="Documentos"><button type="button" className="outbound-documents" aria-label={'Ver ' + row.documents + ' documentos da viagem ' + row.trip} onClick={() => setTrip(row.trip)}><FileText size={16} aria-hidden="true"/>{number(row.documents)}</button></td>
              <td role="cell" data-label="Referência">{stamp(row.referenceAt)}</td>
            </tr>)}</tbody><tfoot role="rowgroup"><tr role="row"><th scope="row" colSpan={5}>Total geral da consulta · {number(d.total)} viagens</th><td role="cell">{number(d.documents)}</td><td role="cell"/></tr></tfoot></table>
          </div>}
        <Pager page={page} total={d.total} size={d.pageSize} set={n => set('page', String(n))}/>
        </>}</Result>
      </section>
    {trip && <TransferDocuments key={trip} trip={trip} close={() => setTrip('')}/>}
  </>;
}

export function Transfers() {
  const [params] = useSearchParams();
  const outbound = params.get('direction') === 'outbound';
  return <>
    <nav className="transfer-directions" aria-label="Sentido das transferências">
      <Link to={root + 'transferencias'} aria-current={!outbound ? 'page' : undefined}><ArrowDownLeft size={18} aria-hidden="true"/>Chegando a SSA</Link>
      <Link to={root + 'transferencias?direction=outbound'} aria-current={outbound ? 'page' : undefined}><ArrowUpRight size={18} aria-hidden="true"/>Saindo de SSA</Link>
    </nav>
    {outbound ? <OutboundTransfers/> : <IncomingTransfers transfer/>}
  </>;
}
