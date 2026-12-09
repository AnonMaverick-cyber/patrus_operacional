import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowUpRight, Download, History, Search, Upload } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { usePortal } from '../App';
import { api, can, number, today } from '../api';
import { Button, DataTable, Empty, Field, Modal, dataColumn } from '../ui';
import { Head, Result, dayLabel, display, stamp, useRead } from './common';
import { positivePage, validDay } from './route-values';
import './audits.css';

type AuditRow = {
  key: string;
  processNumber: string;
  documentNumber: string | null;
  processStatus: string;
  documentStatus: string | null;
  openedAt: string;
  lastScanAt: string | null;
  city: string | null;
  route: string | null;
  volumes: number | null;
  referenceAt: string;
  fields: Record<string, string | number | null>;
};

type AuditQuery = {
  items: AuditRow[];
  total: number;
  page: number;
  pageSize: number;
  documentStatuses: string[];
  statuses: string[];
  latestReferenceAt: string | null;
  summary: { processes: number; rows: number; activeRows: number };
};

type AuditImport = {
  id: string;
  filename: string;
  referenceAt: string;
  receivedAt: string;
  rows: number;
  applied: number;
  ignored: number;
  reused?: boolean;
};

const fieldGroups = [
  { title: 'Processo', fields: [
    'Número do Processo', 'Filial do Processo', 'Tipo do Processo', 'Subtipo do Processo',
    'Status do Processo', 'Data Abertura do Processo', 'Data Encerramento do Processo',
  ] },
  { title: 'Documento e carga', fields: [
    'Número do Documento', 'Status do documento', 'Filial de Emissão do Documento', 'Remetente',
    'Destinatário', 'Valor total NF', 'Total de Volumes', 'Peso considerado NF', 'Última Leitura de Volume',
  ] },
  { title: 'Entrega', fields: [
    'Filial de Entrega', 'Estado', 'Localidade de Entrega', 'Bairro', 'Data de Entrega',
    'Praça de Auditoria', 'Rota de Entrega',
  ] },
];
const groupedFields = new Set(fieldGroups.flatMap(group => group.fields));
const exportChoices = [
  ['processNumber', 'Processo'], ['documentNumber', 'Documento'], ['documentStatus', 'Status do documento'],
  ['processStatus', 'Status do processo'], ['openedAt', 'Abertura'], ['closedAt', 'Encerramento'],
  ['lastScanAt', 'Última leitura'], ['deliveryBranch', 'Filial de entrega'], ['city', 'Cidade'],
  ['route', 'Rota'], ['recipient', 'Destinatário'], ['sender', 'Remetente'],
  ['volumes', 'Volumes'], ['auditReference', 'Referência'],
] as const;
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const openingDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia' });

function fieldValue(label: string, value: string | number) {
  if (label === 'Valor total NF' && typeof value === 'number') return brl.format(value);
  if (typeof value === 'string' && (label.startsWith('Data ') || label === 'Última Leitura de Volume')) {
    if (validDay(value)) return dayLabel(value);
    const localTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(value);
    const date = localTimestamp ? value + '-03:00' : value;
    if (Number.isFinite(Date.parse(date))) return stamp(date);
  }
  return display(value);
}

function AuditDetails({ row, onClose }: { row: AuditRow; onClose: () => void }) {
  const additional = Object.keys(row.fields).filter(label => !groupedFields.has(label));
  const groups = additional.length ? [...fieldGroups, { title: 'Outros dados da planilha', fields: additional }] : fieldGroups;
  return <Modal title={'Processo ' + row.processNumber}
    subtitle={row.documentNumber ? 'Documento ' + row.documentNumber : undefined} onClose={onClose} wide>
    <p className="audit-detail-source">Referência da extração <time dateTime={row.referenceAt}>{stamp(row.referenceAt)}</time></p>
    {groups.map(({ title, fields }) => {
      const filled = fields.filter(label => row.fields[label] != null && row.fields[label] !== '');
      return filled.length ? <section className="audit-detail-group" key={title}>
        <h3>{title}</h3>
        <dl>{filled.map(label => <div key={label}>
          <dt>{label}</dt>
          <dd>{fieldValue(label, row.fields[label]!)}</dd>
        </div>)}</dl>
      </section> : null;
    })}
  </Modal>;
}

function AuditHistory({ onClose }: { onClose: () => void }) {
  const history = useRead<{ items: AuditImport[] }>('audits/imports');
  return <Modal title="Histórico de importações" onClose={onClose} wide>
    <Result q={history}>{(data: { items: AuditImport[] }) => data.items.length ? <ol className="audit-history">
      {data.items.map(batch => <li key={batch.id}>
        <div>
          <strong>{batch.filename}</strong>
          <small>Referência <time dateTime={batch.referenceAt}>{stamp(batch.referenceAt)}</time></small>
          <small>Recebido em <time dateTime={batch.receivedAt}>{stamp(batch.receivedAt)}</time></small>
        </div>
        <dl>
          <div><dt>Linhas lidas</dt><dd>{number(batch.rows)}</dd></div>
          <div><dt>Aplicadas</dt><dd>{number(batch.applied)}</dd></div>
          <div><dt>Ignoradas</dt><dd>{number(batch.ignored)}</dd></div>
        </dl>
      </li>)}
    </ol> : <Empty title="Nenhuma importação registrada" description="" />}</Result>
  </Modal>;
}

function AuditFilters({ params, statuses, documentStatuses, onApply }: {
  params: URLSearchParams;
  statuses: string[];
  documentStatuses: string[];
  onApply: (params: URLSearchParams) => void;
}) {
  const [error, setError] = useState('');
  const status = params.get('documentStatus') ?? '';
  const options = status && !documentStatuses.includes(status) ? [status, ...documentStatuses] : documentStatuses;
  const reset = () => { setError(''); onApply(new URLSearchParams()); };
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const filters = new URLSearchParams();
    for (const [name, value] of new FormData(event.currentTarget)) {
      if (typeof value === 'string' && value.trim()) filters.set(name, value.trim());
    }
    const from = filters.get('from'), to = filters.get('to');
    if (from && to && from > to) {
      setError('A data inicial da abertura deve ser anterior ou igual à data final.');
      return;
    }
    setError('');
    onApply(filters);
  }
  return <form className="audit-filters" role="search" aria-label="Filtrar auditorias" onSubmit={submit}>
    <Field label="Buscar auditorias" className="audit-search">
      <input type="search" name="q" defaultValue={params.get('q') ?? ''} maxLength={120}
        placeholder="Processo, documento, destinatário, cidade ou rota" />
    </Field>
    <Field label="Status do documento">
      <select name="documentStatus" defaultValue={status}>
        <option value="">Todos</option>
        {options.map(option => <option key={option}>{option}</option>)}
      </select>
    </Field>
    <Field label="Status do processo"><select name="status" defaultValue={params.get('status') ?? ''}><option value="">Todos</option>{dataStatusOptions(statuses, params.get('status') ?? '').map(option=><option key={option}>{option}</option>)}</select></Field>
    <Field label="Cidade"><input name="city" defaultValue={params.get('city') ?? ''} maxLength={100}/></Field>
    <Field label="Rota"><input name="route" defaultValue={params.get('route') ?? ''} maxLength={100}/></Field>
    <Field label="Abertura a partir de"><input type="date" name="from" defaultValue={params.get('from') ?? ''} /></Field>
    <Field label="Abertura até"><input type="date" name="to" defaultValue={params.get('to') ?? ''} /></Field>
    <div className="audit-filter-actions">
      <Button type="submit"><Search size={16} aria-hidden="true" /> Filtrar</Button>
      <Button type="button" variant="ghost" onClick={event => { event.currentTarget.form?.reset(); reset(); }}>Limpar</Button>
    </div>
    {error ? <p role="alert" className="audit-form-error">{error}</p> : null}
  </form>;
}

function dataStatusOptions(statuses: string[], selected: string) {
  return selected && !statuses.includes(selected) ? [selected, ...statuses] : statuses;
}

function AuditTable({ data, page, onPage, onSelect, filtered, active }: {
  data: AuditQuery;
  page: number;
  onPage: (page: number) => void;
  onSelect: (row: AuditRow) => void;
  filtered: boolean;
  active: boolean;
}) {
  const currentDay = Date.parse(today());
  const columns = [
    dataColumn('processNumber', 'Processo / documento', (row: AuditRow) => <div className="audit-identity">
      <button className="text-button" type="button" onClick={() => onSelect(row)}
        aria-label={'Ver processo ' + row.processNumber + (row.documentNumber ? ', documento ' + row.documentNumber : '')}>
        {row.processNumber}<ArrowUpRight size={14} aria-hidden="true" />
      </button>
      {row.documentNumber ? <small>Documento {row.documentNumber}</small> : null}
    </div>),
    dataColumn('status', 'Status do documento', (row: AuditRow) => row.documentStatus
      ? <span className="audit-status">{row.documentStatus}</span> : '—'),
    dataColumn('processStatus', 'Status do processo', (row: AuditRow) => row.processStatus),
    dataColumn('openedAt', 'Abertura', (row: AuditRow) => stamp(row.openedAt)),
    ...(active ? [dataColumn('age', 'Dias desde a abertura', (row: AuditRow) => {
      const date = new Date(row.openedAt);
      return Number.isFinite(date.getTime()) ? number((currentDay - Date.parse(openingDay.format(date))) / 86_400_000) : '—';
    })] : []),
    dataColumn('lastScanAt', 'Última leitura', (row: AuditRow) => stamp(row.lastScanAt ?? undefined)),
    dataColumn('city', 'Destino / rota', (row: AuditRow) => <div className="audit-destination">
      {row.city || display(row.route)}{row.city && row.route ? <small>{row.route}</small> : null}
    </div>),
    dataColumn('volumes', 'Volumes', (row: AuditRow) => display(row.volumes)),
  ];
  const lastPage = Math.max(1, Math.ceil(data.total / data.pageSize));
  return !data.items.length ? <Empty
    title={data.total > 0 ? 'Esta página não está disponível' : filtered ? 'Nenhum registro encontrado' : active ? 'Nenhuma auditoria ativa' : 'Nenhuma auditoria importada'}
    description={filtered && data.total === 0 ? 'Ajuste os filtros para buscar outros registros.' : ''}
    action={page > lastPage ? <Button type="button" variant="secondary" onClick={() => onPage(lastPage)}>Voltar à última página</Button> : undefined}
  /> : <DataTable columns={columns} rows={data.items.map(row => ({ ...row, id: row.key }))}
    page={data.page} total={data.total} pageSize={data.pageSize} onPage={onPage} />;
}

export function Audits() {
  const { user } = usePortal();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [detail, setDetail] = useState<AuditRow | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [imported, setImported] = useState<AuditImport | null>(null);
  const [exportedColumns, setExportedColumns] = useState<string[]>(['processNumber','documentNumber','documentStatus','processStatus','lastScanAt','deliveryBranch','city','route','volumes']);
  const allowed = can(user, 'operational', 'import');
  const filters = new URLSearchParams();
  for (const key of ['q', 'status', 'documentStatus', 'city', 'route', 'from', 'to']) {
    const value = params.get(key)?.trim();
    if (value && (['q', 'status', 'documentStatus', 'city', 'route'].includes(key) || validDay(value))) filters.set(key, value);
  }
  const page = positivePage(params.get('page'));
  const active = params.get('view') !== 'all';
  const path = 'audits?' + new URLSearchParams([...filters, ['page', String(page)], ...(active ? [['active', '1']] : [])]);
  const query = useRead<AuditQuery>(path);
  const exportParams = new URLSearchParams(filters);
  if (active) exportParams.set('active', '1');
  exportParams.set('columns', exportedColumns.join(','));
  const upload = useMutation<AuditImport, Error, FormData>({
    mutationFn: body => api('/ssa/audits/imports', { method: 'POST', body }),
    onSuccess: batch => {
      setImported(batch);
      setImportOpen(false);
      void client.invalidateQueries({
        queryKey: ['ssa', user.id, user.branchId],
        predicate: result => /^(audits\?|audits\/imports$)/.test(String(result.queryKey[3])),
      });
    },
  });
  function submitImport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (upload.isPending) return;
    upload.mutate(new FormData(event.currentTarget));
  }
  function goTo(pageNumber: number) {
    const next = new URLSearchParams(filters);
    if (!active) next.set('view', 'all');
    next.set('page', String(pageNumber));
    setParams(next);
  }
  function applyFilters(next: URLSearchParams) {
    if (!active) next.set('view', 'all');
    setParams(next);
  }
  function selectView(showAll: boolean) {
    const next = new URLSearchParams(filters);
    if (showAll) next.set('view', 'all');
    setParams(next);
  }
  function startImport() {
    if (!upload.isPending) upload.reset();
    setImportOpen(true);
  }

  return <div className="audits-page">
    <Head title="Auditorias" sub="Consulte processos, documentos e leituras de volumes das auditorias importadas.">
      <Button type="button" variant="secondary" onClick={() => setHistoryOpen(true)}>
        <History size={16} aria-hidden="true" /> Histórico de importações
      </Button>
      {allowed ? <Button type="button" onClick={startImport} disabled={upload.isPending}>
        <Upload size={16} aria-hidden="true" /> Importar auditorias
      </Button> : null}
    </Head>
    {upload.isPending && !importOpen ? <p role="status" className="notice">Importação em andamento…</p> : null}
    {upload.error && !importOpen ? <p role="alert" className="notice">{upload.error.message}</p> : null}
    {imported ? <div className="notice audit-import-result" role="status">
      {imported.reused
        ? <>Arquivo já recebido com referência de <strong>{stamp(imported.referenceAt)}</strong>.</>
        : <><strong>Importação concluída.</strong> {number(imported.applied)} linhas aplicadas e {number(imported.ignored)} ignoradas.</>}
    </div> : null}
    <section className="panel audit-records" aria-labelledby="audit-records-title">
      <div className="audit-records-heading">
        <h2 id="audit-records-title">Registros de auditoria</h2>
        {query.data?.latestReferenceAt ? <p>Referência mais recente <time dateTime={query.data.latestReferenceAt}>{stamp(query.data.latestReferenceAt)}</time></p> : null}
      </div>
      {query.data?.summary.rows ? <dl className="audit-summary" aria-label="Resumo da base importada">
        <div><dt>Processos</dt><dd>{number(query.data.summary.processes)}</dd></div>
        <div><dt>Registros ativos</dt><dd>{number(query.data.summary.activeRows)}</dd></div>
        <div><dt>Registros na base</dt><dd>{number(query.data.summary.rows)}</dd></div>
      </dl> : null}
      <div className="audit-view-bar">
        <div className="audit-views" role="group" aria-label="Exibição das auditorias">
          <Button type="button" variant={active ? '' : 'ghost'} aria-pressed={active} onClick={() => selectView(false)}>Ativas</Button>
          <Button type="button" variant={active ? 'ghost' : ''} aria-pressed={!active} onClick={() => selectView(true)}>Todas</Button>
        </div>
        {active ? <p>Exclui documentos arquivados e concluídos.</p> : null}
      </div>
      <AuditFilters key={filters.toString()} params={filters} statuses={query.data?.statuses ?? []} documentStatuses={query.data?.documentStatuses ?? []} onApply={applyFilters} />
      {can(user, 'operational', 'export') ? <div className="audit-export-tools"><details><summary>Colunas para exportar</summary><div>{exportChoices.map(([key,label])=><label key={key}><input type="checkbox" checked={exportedColumns.includes(key)} onChange={event=>setExportedColumns(current=>event.target.checked?[...current,key]:current.filter(column=>column!==key))}/>{label}</label>)}</div></details><a className="btn secondary" aria-disabled={!exportedColumns.length} href={exportedColumns.length?'/api/ssa/audits/export?'+exportParams:undefined}><Download size={16} aria-hidden="true"/>Exportar resultados filtrados</a></div> : null}
      <Result q={query} loadingVariant="table">{(data: AuditQuery) => <AuditTable data={data} page={page}
        onPage={goTo} onSelect={setDetail} filtered={filters.size > 0} active={active} />}</Result>
    </section>
    {detail ? <AuditDetails row={detail} onClose={() => setDetail(null)} /> : null}
    {historyOpen ? <AuditHistory onClose={() => setHistoryOpen(false)} /> : null}
    {importOpen && allowed ? <Modal title="Importar auditorias" onClose={() => setImportOpen(false)}>
      <form className="audit-import-form" aria-busy={upload.isPending} onSubmit={submitImport}>
        <Field label="Planilha de auditorias" hint="Arquivo .xlsx com a aba Consulta. Os registros serão carregados na base automaticamente.">
          <input type="file" name="file" accept=".xlsx" required disabled={upload.isPending} />
        </Field>
        <p className="audit-import-criteria">A data de recebimento será registrada automaticamente. Processos ausentes continuam disponíveis.</p>
        {upload.error ? <p className="audit-form-error" role="alert">{upload.error.message}</p> : null}
        <div className="audit-import-actions">
          <Button type="button" variant="secondary" onClick={() => setImportOpen(false)}>Fechar</Button>
          <Button type="submit" busy={upload.isPending}>{upload.isPending ? 'Importando…' : 'Importar planilha'}</Button>
        </div>
      </form>
    </Modal> : null}
  </div>;
}
