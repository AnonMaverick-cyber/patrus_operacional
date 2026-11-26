import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Plus,
  Search,
  Download,
  Camera,
  FileSpreadsheet,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  RefreshCw,
  Play,
  ClipboardList,
  FileText,
} from 'lucide-react';
import { usePortal } from './App';
import { api, save, query, iso, today, number, date, can, labels } from './api';
import { Button, Field, Select, Badge, DataTable, Empty, Skeleton, useFeedback } from './ui';
import { Heading } from './pages';
import { BasicForm } from './forms';
import { Lookup } from './Lookup';
const col = (key: string, title: string, render?: (r: any) => React.ReactNode) => ({
  accessorKey: key,
  header: title,
  cell: (i: any) => (render ? render(i.row.original) : String(i.getValue() ?? '—')),
});
export function OperationsPage({ kind }: { kind: string }) {
  const { user, open } = usePortal();
  const [page, setPage] = useState(1),
    [search, setSearch] = useState(''),
    [status, setStatus] = useState('');
  const module = kind === 'maintenance' ? 'jacks' : 'stock';
  const { data, isPending, error } = useQuery({
    queryKey: ['extended-list', kind, page, search, status],
    queryFn: () => api(`/list/${kind}?${query({ page, q: search, status })}`),
    enabled: can(user, module),
  });
  const title =
    kind === 'maintenance'
      ? 'Manutenção de paleteiras'
      : kind === 'stock-actions'
        ? 'Movimentações e descarte'
        : 'Baixas administrativas de pendências';
  const action = kind === 'maintenance' ? 'maintenance' : 'stock-action';
  const columns =
    kind === 'maintenance'
      ? [
          col('code', 'ORDEM', (r) => (
            <strong>
              {r.code}
              <small>{r.jack.code}</small>
            </strong>
          )),
          col('kind', 'TIPO', (r) => (r.kind === 'PREVENTIVE' ? 'Preventiva' : 'Corretiva')),
          col('dueDate', 'DATA PROGRAMADA', (r) => date(r.dueDate)),
          col('responsible', 'RESPONSÁVEL'),
          col('intervalDays', 'RECORRÊNCIA', (r) =>
            r.intervalDays ? `${r.intervalDays} dias` : 'Única',
          ),
          col('status', 'SITUAÇÃO', (r) => <Badge status={r.status} />),
          col('actions', 'AÇÕES', (r) => (
            <div className="row-actions">
              {can(user, 'jacks', 'create') && !['COMPLETED', 'CANCELLED'].includes(r.status) && (
                <Button variant="ghost" onClick={() => open('maintenance-update', r)}>
                  Tratar ordem
                </Button>
              )}
              <Button variant="ghost" onClick={() => open('detail', { ...r, module: 'jacks' })}>
                Evidências
              </Button>
            </div>
          )),
        ]
      : [
          col('code', 'DOCUMENTO', (r) => (
            <strong>
              {r.code || r.id.slice(0, 8)}
              <small>{date(r.createdAt)}</small>
            </strong>
          )),
          col('kind', 'OPERAÇÃO', (r) => labels[r.kind] || r.kind || 'Baixa de obrigação'),
          col('quantity', 'QUANTIDADE', (r) => number(r.quantity)),
          col('reason', 'JUSTIFICATIVA'),
          col('status', 'SITUAÇÃO', (r) => <Badge status={r.status} />),
          col('actions', 'AÇÕES', (r) => (
            <div className="row-actions">
              {r.status === 'PENDING' && can(user, 'stock', 'approve') && (
                <Button
                  variant="ghost"
                  onClick={() =>
                    open(kind === 'stock-actions' ? 'approve-action' : 'approve-liability', r)
                  }
                >
                  Conferir e aprovar
                </Button>
              )}
              <Button variant="ghost" onClick={() => open('detail', { ...r, module: 'stock' })}>
                Evidências
              </Button>
            </div>
          )),
        ];
  return (
    <>
      <Heading
        title={title}
        description={
          kind === 'maintenance'
            ? 'Planejamento, peças, checklist de liberação e programação da próxima manutenção.'
            : 'Solicitações formais com aprovação, rastreabilidade e movimentação pelo backend.'
        }
        action={
          kind !== 'liability-adjustments' &&
          can(user, module, kind === 'maintenance' ? 'create' : 'adjust') ? (
            <Button onClick={() => open(action)}>
              <Plus size={17} />
              {kind === 'maintenance' ? 'Agendar manutenção' : 'Solicitar movimentação'}
            </Button>
          ) : undefined
        }
      />
      {error && <div className="inline-error">{(error as Error).message}</div>}
      <section className="panel">
        <div className="table-toolbar">
          <div className="table-search">
            <Search size={17} />
            <input
              aria-label="Buscar ordens"
              placeholder="Buscar código, responsável..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select
            aria-label="Situação da solicitação"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Todas as situações</option>
            {(kind === 'maintenance'
              ? ['SCHEDULED', 'IN_PROGRESS', 'WAITING_PARTS', 'COMPLETED', 'CANCELLED']
              : ['PENDING', 'APPROVED', 'REJECTED']
            ).map((s) => (
              <option key={s} value={s}>
                {labels[s] || s}
              </option>
            ))}
          </Select>
          <a
            className="button secondary"
            href={`/api/reports/export?${query({ report: kind, format: 'xlsx', status, q: search })}`}
          >
            <Download size={16} />
            Exportar
          </a>
        </div>
        <DataTable
          columns={columns}
          rows={data?.rows || []}
          total={data?.total || 0}
          page={page}
          onPage={setPage}
          loading={isPending}
        />
      </section>
    </>
  );
}
export function PendingHub() {
  const { user, open } = usePortal();
  const [search, setSearch] = useState(''),
    [kind, setKind] = useState(''),
    [overdue, setOverdue] = useState(false);
  const { data: all = [], isPending } = useQuery({
    queryKey: ['all-pending'],
    queryFn: async () => {
      const parts = await Promise.all([
        can(user, 'dispatches') ? api('/obligations?kind=DRIVER&open=true') : [],
        can(user, 'transfers') ? api('/obligations?kind=BRANCH&open=true') : [],
        can(user, 'transfers') ? api('/obligations?kind=BRANCH&direction=OUTBOUND&open=true') : [],
      ]);
      return parts.flat().map((o: any) => ({
        ...o,
        direction:
          o.counterpartyId === user.branchId && o.kind === 'BRANCH' ? 'OUTBOUND' : 'INBOUND',
      }));
    },
  });
  const rows = all.filter(
    (r: any) =>
      (!kind || r.kind === kind) &&
      (!overdue || r.overdue) &&
      `${r.counterparty} ${r.document} ${r.rps} ${r.plate}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const [page, setPage] = useState(1);
  return (
    <>
      <Heading
        title="Central de pendências"
        description="Motoristas, filiais e obrigações da nossa unidade, sem compensação automática de saldos."
        action={
          <Link className="button secondary" to="/liability-adjustments">
            Ajustes autorizados
          </Link>
        }
      />
      <div className="summary-grid">
        {[
          [
            'Motoristas',
            all
              .filter((r: any) => r.kind === 'DRIVER')
              .reduce((s: number, r: any) => s + r.pending, 0),
          ],
          [
            'A receber de filiais',
            all
              .filter((r: any) => r.kind === 'BRANCH' && r.direction === 'INBOUND')
              .reduce((s: number, r: any) => s + r.pending, 0),
          ],
          [
            'A devolver a filiais',
            all
              .filter((r: any) => r.direction === 'OUTBOUND')
              .reduce((s: number, r: any) => s + r.pending, 0),
          ],
          [
            'Vencidos',
            all.filter((r: any) => r.overdue).reduce((s: number, r: any) => s + r.pending, 0),
          ],
        ].map(([label, value]) => (
          <div className="summary-card" key={String(label)}>
            <span>{label}</span>
            <strong>{number(Number(value))}</strong>
          </div>
        ))}
      </div>
      <section className="panel">
        <div className="table-toolbar">
          <div className="table-search">
            <Search size={16} />
            <input
              placeholder="Buscar responsável, RPS, placa..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Todos os responsáveis</option>
            <option value="DRIVER">Motoristas</option>
            <option value="BRANCH">Filiais</option>
          </Select>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={overdue}
              onChange={(e) => setOverdue(e.target.checked)}
            />
            Somente vencidas
          </label>
        </div>
        <DataTable
          columns={[
            col('document', 'DOCUMENTO', (r) => (
              <strong>
                {r.document}
                <small>{r.rps}</small>
              </strong>
            )),
            col('counterparty', 'RESPONSÁVEL'),
            col('direction', 'SENTIDO', (r) =>
              r.direction === 'OUTBOUND' ? 'A devolver' : 'A receber',
            ),
            col('palletType', 'TIPO', (r) => r.palletType.name),
            col('pending', 'PENDENTE'),
            col('awaiting', 'AGUARDANDO'),
            col('dueDate', 'PRAZO', (r) => date(r.dueDate)),
            col('status', 'SITUAÇÃO', (r) => <Badge status={r.status} overdue={r.overdue} />),
            col('actions', 'AÇÕES', (r) => (
              <div className="row-actions">
                {r.pending > 0 && can(user, 'returns', 'create') && (
                  <Button
                    variant="ghost"
                    onClick={() =>
                      open('return', {
                        kind: r.kind,
                        direction: r.direction,
                        counterpartyId: r.partyId,
                      })
                    }
                  >
                    Devolução
                  </Button>
                )}
                {r.branchId === user.branchId && r.pending > 0 && can(user, 'stock', 'adjust') && (
                  <Button variant="ghost" onClick={() => open('liability', r)}>
                    Solicitar ajuste
                  </Button>
                )}
              </div>
            )),
          ]}
          rows={rows.slice((page - 1) * 20, page * 20)}
          total={rows.length}
          page={page}
          onPage={setPage}
          loading={isPending}
        />
      </section>
    </>
  );
}
export function AdvancedReports() {
  const { user } = usePortal();
  const { data: catalog = [] } = useQuery({
    queryKey: ['report-catalog'],
    queryFn: () => api('/reports/catalog'),
  });
  const [report, setReport] = useState('dispatches'),
    [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [driverId, setDriver] = useState(''),
    [vehicleId, setVehicle] = useState(''),
    [palletTypeId, setType] = useState(''),
    [carrier, setCarrier] = useState(''),
    [status, setStatus] = useState(''),
    [kind, setKind] = useState('DRIVER');
  const filters = {
    report,
    from: from ? iso(from) : '',
    to: to ? iso(to, true) : '',
    driverId,
    vehicleId,
    palletTypeId,
    carrier,
    status,
    kind: report === 'obligations' ? kind : undefined,
  };
  return (
    <>
      <Heading
        title="Relatórios operacionais"
        description="Filtros aplicados no backend, totalizadores e exportação completa dos campos."
      />
      <div className="reports-layout">
        <section className="panel report-list">
          {catalog.map((r: any) => (
            <button
              key={r.id}
              className={report === r.id ? 'active' : ''}
              onClick={() => setReport(r.id)}
            >
              <FileText size={17} />
              {r.title}
            </button>
          ))}
        </section>
        <section className="panel report-builder">
          <div className="report-icon">
            <FileText size={30} />
          </div>
          <h2>{catalog.find((r: any) => r.id === report)?.title || 'Selecione um relatório'}</h2>
          <p className="muted">
            Dados da filial {user.branch.code}. O PDF inclui totais e anexo para campos longos; a
            planilha preserva quantidades numéricas.
          </p>
          <div className="form-grid">
            <Field label="Data inicial">
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="Data final">
              <input type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
            <Field label="Motorista">
              <Lookup
                label="Filtrar motorista"
                type="drivers"
                value={driverId}
                onChange={setDriver}
              />
            </Field>
            <Field label="Veículo">
              <Lookup
                label="Filtrar veículo"
                type="vehicles"
                value={vehicleId}
                onChange={setVehicle}
              />
            </Field>
            <Field label="Tipo de palete">
              <Lookup
                label="Filtrar tipo de palete"
                type="pallet-types"
                value={palletTypeId}
                onChange={setType}
              />
            </Field>
            <Field label="Transportadora">
              <input value={carrier} onChange={(e) => setCarrier(e.target.value)} />
            </Field>
            <Field label="Situação">
              <Select value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">Todas</option>
                {[
                  'OPEN',
                  'PARTIAL',
                  'IN_TRANSIT',
                  'CLOSED',
                  'DISCREPANCY',
                  'RECEIVED',
                  'APPROVED',
                  'PENDING',
                ].map((s) => (
                  <option key={s} value={s}>
                    {labels[s]}
                  </option>
                ))}
              </Select>
            </Field>
            {report === 'obligations' && (
              <Field label="Responsabilidade">
                <Select value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="DRIVER">Motoristas</option>
                  <option value="BRANCH">Filiais</option>
                </Select>
              </Field>
            )}
          </div>
          <div className="report-formats">
            {['xlsx', 'pdf', 'csv'].map((format) => (
              <a
                key={format}
                href={`/api/reports/export?${query({ ...filters, format })}`}
                target="_blank"
                rel="noreferrer"
              >
                <Download size={24} />
                <strong>{format.toUpperCase()}</strong>
                <small>
                  {format === 'pdf'
                    ? 'Abrir para conferir e imprimir'
                    : 'Baixar registros filtrados'}
                </small>
              </a>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
const targets: Record<string, string> = {
  daily:'Atualização diária de saídas e devoluções',apisul:'Monitoramento Apisul — captura completa',
  drivers: 'Cadastro de motoristas',
  vehicles: 'Cadastro de veículos',
  branches: 'Cadastro de filiais',
  'pallet-types': 'Tipos de paletes',
  jacks: 'Cadastro de paleteiras',
  stock: 'Estoque físico inicial',
  'driver-balances': 'Pendências iniciais de motoristas',
  'branch-balances': 'Saldo inicial a receber de filiais',
  'branch-payables': 'Saldo inicial a devolver para filiais',
  history: 'Histórico misto em ordem cronológica',
  'dispatch-history': 'Histórico de saídas',
  'return-history': 'Histórico de retornos de motoristas',
  'transfer-history': 'Histórico de transferências',
  'receipt-history': 'Histórico de recebimentos de RPS',
  'transfer-return-history': 'Histórico de retornos entre filiais',
};
export function AdvancedImport() {
  const { user, refresh } = usePortal(),
    { toast } = useFeedback();
  const [file, setFile] = useState<File | null>(null),
    [wb, setWb] = useState<any>(null),
    [sheet, setSheet] = useState(''),
    [target, setTarget] = useState('drivers'),
    [header, setHeader] = useState(1),
    [cutoff, setCutoff] = useState(today()),
    [effective, setEffective] = useState(today()),
    [mapping, setMapping] = useState<Record<string, number>>({}),
    [batch, setBatch] = useState<any>(null),
    [skip, setSkip] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false);
  const { data: history } = useQuery({
    queryKey: ['import-history'],
    queryFn: () => api('/list/imports?limit=20'),
  });
  const load = async (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    setWb(null);
    setBatch(null);
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', f);
      form.append('headerRow', String(header));
      const result = await api('/imports/sheets', { method: 'POST', body: form });
      setWb(result);
      setSheet(result.sheets[0]?.name || '');
      setMapping({});
    } catch (e: any) {
      toast(e.message, true);
    } finally {
      setBusy(false);
    }
  };
  const current = wb?.sheets.find((s: any) => s.name === sheet),
    headers = current?.preview?.[0] || [];
  return (
    <>
      <Heading
        title="Importação de planilhas"
        description="Abas e colunas mapeadas pelo usuário, com validação e execução auditada."
      />
      <div className="notice">
        <ShieldCheck size={19} />
        <span>
          Escolha saldos consolidados ou histórico das mesmas obrigações. O sistema bloqueia a
          combinação e identifica duplicações entre arquivos. O histórico misto é processado em
          ordem de data; cadastre as referências e o estoque inicial antes de importá-lo.
        </span>
      </div>
      <section className="panel import-panel">
        <div className="form-grid">
          <Field label="Linha do cabeçalho">
            <input
              type="number"
              min={1}
              max={1000}
              value={header}
              onChange={(e) => {
                setHeader(Number(e.target.value));
                setWb(null);
                setBatch(null);
              }}
            />
          </Field>
          {file && (
            <Button busy={busy} variant="secondary" onClick={() => load(file)}>
              Reler o arquivo com este cabeçalho
            </Button>
          )}
        </div>
        <label
          className="upload-zone"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            load(e.dataTransfer.files[0]);
          }}
        >
          <FileSpreadsheet size={32} />
          <strong>{file?.name || 'Selecione ou arraste a planilha .xlsx desbloqueada'}</strong>
          <small>
            Até 10 MB e 10.000 linhas; arquivos protegidos por senha precisam ser desbloqueados na
            origem.
          </small>
          <input
            aria-label="Selecionar planilha"
            type="file"
            accept=".xlsx"
            disabled={busy || !can(user, 'imports', 'import')}
            onChange={(e) => load(e.target.files?.[0])}
          />
        </label>
        {busy&&<progress aria-label="Processando planilha"/>}
        {wb && (
          <>
            <div className="form-grid">
              <Field label="Aba da planilha">
                <Select
                  value={sheet}
                  onChange={(e) => {
                    setSheet(e.target.value);
                    setMapping({});
                    setBatch(null);
                  }}
                >
                  {wb.sheets.map((s: any) => (
                    <option key={s.name} value={s.name}>
                      {s.name} · {s.rows} linhas
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Tipo de importação">
                <Select
                  value={target}
                  onChange={(e) => {
                    setTarget(e.target.value);
                    setMapping({});
                    setBatch(null);
                  }}
                >
                  {Object.keys(wb.fields).map((t) => (
                    <option key={t} value={t}>
                      {targets[t] || t}
                    </option>
                  ))}
                </Select>
              </Field>
              {!['drivers', 'vehicles', 'branches', 'pallet-types', 'jacks','apisul'].includes(target) && (
                <Field label="Data de corte / fim do histórico">
                  <input
                    type="date"
                    required
                    max={today()}
                    value={cutoff}
                    onChange={(e) => {
                      setCutoff(e.target.value);
                      setBatch(null);
                    }}
                  />
                </Field>
              )}
              {target === 'stock' && (
                <Field label="Data efetiva da contagem inicial">
                  <input
                    type="date"
                    max={cutoff}
                    required
                    value={effective}
                    onChange={(e) => {
                      setEffective(e.target.value);
                      setBatch(null);
                    }}
                  />
                </Field>
              )}
            </div>
            {['history','daily'].includes(target) && (
              <div className="notice amber">
                <AlertCircle size={18} />
                <span>
                  A coluna operation aceita SAIDA, RETORNO, TRANSFERENCIA, RECEBIMENTO e
                  RETORNO_FILIAL. Cada evento precisa dos campos correspondentes; devoluções devem
                  indicar o documento original. O estoque inicial deve representar a posição
                  anterior ao primeiro evento.
                </span>
              </div>
            )}
            <h3>Prévia da aba</h3>
            <div className="table-scroll import-preview">
              <table>
                <thead>
                  <tr>
                    {headers.map((h: any, i: number) => (
                      <th key={i}>{String(h || `Coluna ${i + 1}`)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {current?.preview?.slice(1).map((row: any[], i: number) => (
                    <tr key={i}>
                      {headers.map((_: any, j: number) => (
                        <td key={j}>{String(row[j] ?? '')}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h3>Associar colunas</h3>
            <div className="form-grid">
              {wb.fields[target].map((name: string) => (
                <Field
                  key={name}
                  label={`${name}${wb.required[target].includes(name) ? ' *' : ''}`}
                >
                  <Select
                    aria-label={`Mapear ${name}`}
                    value={mapping[name] ?? -1}
                    onChange={(e) => {
                      setMapping({ ...mapping, [name]: Number(e.target.value) });
                      setBatch(null);
                    }}
                  >
                    <option value={-1}>Não importar / selecione...</option>
                    {headers.map((h: any, i: number) => (
                      <option key={i} value={i}>
                        {String(h || `Coluna ${i + 1}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
              ))}
            </div>
            <div className="form-footer">
              <span className="muted">A prévia não altera os saldos.</span>
              <Button
                busy={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const form = new FormData();
                    form.append('file', file!);
                    form.append('headerRow', String(header));
                    form.append('sheet', sheet);
                    form.append('target', target);
                    form.append('mapping', JSON.stringify(mapping));
                    form.append('cutoff', iso(cutoff, true));
                    if (target === 'stock') form.append('effectiveDate', iso(effective));
                    setBatch(await api('/imports/preview', { method: 'POST', body: form }));
                    setConfirmed(false);
                  } catch (e: any) {
                    toast(e.message, true);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Validar registros <ArrowRight size={16} />
              </Button>
            </div>
          </>
        )}
        {batch && (
          <div className="import-result">
            <h3>
              Validação: {batch.valid} de {batch.total} registros válidos
            </h3>
            {batch.summary&&<><p>{batch.summary.new} novos · {batch.summary.updated} atualizados · {batch.summary.duplicates} já existentes · {batch.summary.inconsistent} inconsistentes</p>
            <details><summary>Conferir classificação por linha (até 100)</summary><ul>{batch.rows.map((r:any)=><li key={r.row}>Linha {r.row} · {!r.valid?'Inconsistente':({NEW:'Novo',UPDATED:'Atualização',DUPLICATE:'Já existente'} as any)[r.review?.state]||'Novo'} · {r.data.document||r.data.rps||r.data.trip||r.data.code||r.data.name}</li>)}</ul></details></>}
            {batch.errors.length > 0 && (
              <>
                <div className="error-list">
                  {batch.errors.map((e: any, i: number) => (
                    <p key={i}>
                      Linha {e.row}: {e.message}
                    </p>
                  ))}
                </div>
                <Button
                  variant="secondary"
                  onClick={() => {
                    const text =
                      'Linha;Erro\r\n' +
                      batch.errors
                        .map((e: any) => `${e.row};"${String(e.message).replaceAll('"', '""')}"`)
                        .join('\r\n');
                    const url = URL.createObjectURL(
                      new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' }),
                    );
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'erros-importacao.csv';
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                >
                  <Download size={16} />
                  Baixar relatório de erros
                </Button>
              </>
            )}
            {batch.status === 'COMMITTED' ? (
              <div className="notice green">
                <CheckCircle2 size={18} />
                Importação concluída e registrada.
              </div>
            ) : (
              <>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={skip}
                    onChange={(e) => setSkip(e.target.checked)}
                  />
                  Ignorar registros inválidos, mantendo seus erros no histórico
                </label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  Conferi as colunas, as quantidades e o período; autorizo esta importação.
                </label>
                <Button
                  busy={busy}
                  disabled={!confirmed || !batch.valid || !can(user, 'imports', 'approve')}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const result = await save(`/imports/${batch.id}/commit`, {
                        skipInvalid: skip,
                      });
                      setBatch({ ...batch, status: 'COMMITTED' });
                      await refresh();
                      toast(
                        `${result.imported} registros importados; ${result.skipped} ignorados.`,
                      );
                    } catch (e: any) {
                      toast(e.message, true);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <CheckCircle2 size={17} />
                  Confirmar importação
                </Button>
              </>
            )}
          </div>
        )}
      </section>
      <section className="panel detail-obligations">
        <div className="panel-heading">
          <h3>Histórico de importações</h3>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Arquivo</th>
                <th>Aba</th>
                <th>Destino</th>
                <th>Modo</th>
                <th>Importados</th>
                <th>Situação</th>
              </tr>
            </thead>
            <tbody>
              {history?.rows?.map((r: any) => (
                <tr key={r.id}>
                  <td>
                    {r.filename}
                    <small>{date(r.createdAt)}</small>
                  </td>
                  <td>{r.sheet}</td>
                  <td>{targets[r.target] || r.target}</td>
                  <td>{r.mode}</td>
                  <td>{r.imported}</td>
                  <td>
                    <Badge status={r.status} />
                    {r.status==='COMMITTED'&&r.imported>0&&['daily','drivers','jacks'].includes(r.target)&&can(user,'imports','reverse')&&<Button variant="ghost" onClick={async()=>{const reason=window.prompt('Justificativa da reversão deste lote (mínimo de 10 caracteres)');if(!reason)return;try{await save('/imports/'+r.id+'/undo',{reason});await refresh();toast('Lote revertido.');}catch(e:any){toast(e.message,true);}}}>Reverter lote</Button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!history?.rows?.length && <Empty title="Nenhuma importação realizada" />}
        </div>
      </section>
    </>
  );
}
export function BackupPanel() {
  const { user, refresh } = usePortal(),
    { toast } = useFeedback();
  const { data, isPending, error } = useQuery({
    queryKey: ['backup-status'],
    queryFn: () => api('/system/backup'),
    enabled: user.role === 'SUPERADMIN',
    refetchInterval: 5000,
  });
  const [busy, setBusy] = useState(false);
  if (user.role !== 'SUPERADMIN')
    return <div className="notice">Backups completos são gerenciados pelo superadministrador.</div>;
  if (isPending) return <Skeleton />;
  if (error) return <div className="inline-error">{(error as Error).message}</div>;
  const running = data.jobs.some((j: any) => j.status === 'RUNNING');
  const run = async (kind: string, filename?: string) => {
    setBusy(true);
    try {
      await save(`/system/backup/${kind}`, filename ? { filename } : {});
      await refresh();
      toast('Operação iniciada. Acompanhe o resultado abaixo.');
    } catch (e: any) {
      toast(e.message, true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <section className="panel settings-panel">
        <h3>Agenda de backup do servidor nativo</h3>
        <p className="muted">
          O agendamento é executado enquanto o servidor estiver ligado. O arquivo é criptografado e
          inclui banco, anexos e configuração.
        </p>
        <BasicForm
          fields={[
            { key: 'enabled', label: 'Executar backup automático diariamente', type: 'checkbox' },
            { key: 'time', label: 'Horário (America/Bahia)', type: 'time', required: true },
            {
              key: 'retentionDays',
              label: 'Retenção dos arquivos (dias)',
              type: 'number',
              min: 1,
              max: 3650,
            },
            {
              key: 'directory',
              label: 'Diretório autorizado de destino',
              required: true,
              full: true,
            },
          ]}
          defaults={data.settings}
          onSubmit={async (d) => {
            await save('/system/backup/settings', d);
            await refresh();
            toast('Agenda de backup salva.');
          }}
          submit="Salvar agenda"
        />
        <div className="button-row">
          <Button disabled={running} busy={busy} onClick={() => run('run')}>
            <Play size={16} />
            Executar backup agora
          </Button>
        </div>
      </section>
      <section className="panel">
        <div className="panel-heading">
          <h3>Execuções e testes de restauração</h3>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Início</th>
                <th>Operação</th>
                <th>Resultado</th>
                <th>Arquivo</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.jobs.map((j: any) => (
                <tr key={j.id}>
                  <td>{new Date(j.startedAt).toLocaleString('pt-BR')}</td>
                  <td>{j.kind === 'BACKUP' ? 'Backup' : 'Teste de restauração'}</td>
                  <td>
                    <Badge status={j.status} />
                    <small>{j.message}</small>
                  </td>
                  <td>{j.filename || '—'}</td>
                  <td>
                    {j.kind === 'BACKUP' && j.status === 'SUCCESS' && j.filename && (
                      <Button
                        disabled={running || busy}
                        variant="ghost"
                        onClick={() => run('verify', j.filename)}
                      >
                        Testar restauração
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.jobs.length && <Empty title="Nenhuma execução registrada" />}
        </div>
      </section>
    </>
  );
}
export function AdvancedSettings() {
  const { user, refresh } = usePortal(),
    { toast } = useFeedback();
  const {
    data: s,
    isPending,
    error,
  } = useQuery({ queryKey: ['settings'], queryFn: () => api('/settings') });
  return (
    <>
      <Heading
        title="Configurações do sistema"
        description="Políticas operacionais, alertas, retenção e backup do servidor interno."
      />
      {isPending ? (
        <Skeleton />
      ) : error ? (
        <div className="inline-error">{(error as Error).message}</div>
      ) : (
        s && (
          <section className="panel settings-panel">
            <BasicForm
              fields={[
                {
                  key: 'domains',
                  label: 'Domínios corporativos autorizados, separados por vírgula',
                  required: true,
                  full: true,
                },
                {
                  key: 'settleDamaged',
                  label: 'Paletes danificados conferidos baixam a obrigação',
                  type: 'checkbox',
                },
                {
                  key: 'blockOverdueDrivers',
                  label: 'Bloquear saída para motorista com pendência vencida',
                  type: 'checkbox',
                },
                {
                  key: 'agingBands',
                  label: 'Limites das faixas de atraso em dias',
                  required: true,
                  hint: 'Ex.: 3, 7, 15, 30. Os intervalos serão montados automaticamente.',
                },
                {
                  key: 'notifyBeforeDays',
                  label: 'Antecedência de alerta (dias)',
                  type: 'number',
                  min: 0,
                  max: 60,
                },
                {
                  key: 'notificationIntervalMinutes',
                  label: 'Intervalo padrão de notificações (minutos)',
                  type: 'number',
                  min: 1,
                  max: 1440,
                },
                {
                  key: 'retentionDays',
                  label: 'Política de retenção operacional (dias)',
                  type: 'number',
                  min: 30,
                  max: 3650,
                },
                {
                  key: 'allowCorporateEmail',
                  label: 'Integração SMTP autorizada pela TI para cobranças',
                  type: 'checkbox',
                },
              ]}
              defaults={{
                domains: s.domains.join(', '),
                settleDamaged: true,
                blockOverdueDrivers: false,
                notifyBeforeDays: 2,
                notificationIntervalMinutes: 5,
                retentionDays: 365,
                ...s.policy,
                agingBands: (s.policy.agingBands || [3, 7, 15, 30]).join(', '),
              }}
              onSubmit={async (d) => {
                if (user.role !== 'SUPERADMIN')
                  throw new Error('Somente o superadministrador altera as políticas globais.');
                const { domains, agingBands, ...policy } = d;
                await save('/settings', {
                  domains: domains
                    .split(',')
                    .map((s: string) => s.trim())
                    .filter(Boolean),
                  policy: {
                    ...policy,
                    agingBands: agingBands.split(',').map((v: string) => Number(v.trim())),
                  },
                });
                await refresh();
                toast('Políticas atualizadas.');
              }}
              submit="Salvar políticas"
              warning="Os saldos operacionais e o histórico auditável não são apagados automaticamente pela política de retenção. O prazo orienta a administração; a limpeza automática remove apenas sessões e tokens expirados."
            />
          </section>
        )
      )}
      <BackupPanel />
    </>
  );
}
