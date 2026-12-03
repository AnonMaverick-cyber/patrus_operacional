import { useEffect, useState, useDeferredValue } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Plus,
  Search,
  Download,
  FileText,
  ChevronRight,
  ArrowUpRight,
  ArrowDownLeft,
  MoreHorizontal,
  Check,
  RotateCcw,
  Eye,
  Edit3,
  Send,
  Copy,
  Upload,
  FileSpreadsheet,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  QrCode,
  Truck,
  Package,
  Building2,
  Clock3,
  Warehouse,
  Filter,
  X,
  Bell,
  Archive,
  ExternalLink,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import { api, save, query, number, date, can, iso, today, labels, roleNames } from './api';
import { Badge, Button, ContentHeader, dataColumn as column, DataTable, Empty, Field, Select, Skeleton, useFeedback } from './ui';
import { usePortal } from './App';
import './approval.css';
import { BasicForm } from './forms';
export function Heading({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className="heading-actions">{action}</div>
    </div>
  );
}
function ErrorMessage({ error }: { error: any }) {
  return error ? (
    <div className="inline-error" role="alert">
      <AlertCircle size={18} />
      {error.message}
    </div>
  ) : null;
}
const modules: Record<
  string,
  { title: string; description: string; action?: string; form?: string; module?: string }
> = {
  compensations: {
    title: 'Compensações autorizadas',
    description: 'Baixas aprovadas nos dois sentidos, sem criar movimentação física.',
    module: 'transfers',
    action: 'Solicitar compensação',
    form: 'compensation',
  },
  dispatches: {
    title: 'Saída de paletes',
    description: 'Identifique cada saída e acompanhe a responsabilidade até a devolução.',
    action: 'Nova saída',
    form: 'dispatch',
  },
  returns: {
    title: 'Retorno de paletes',
    description: 'Devoluções vinculadas, conferidas e distribuídas entre as saídas originais.',
    action: 'Registrar devolução',
    form: 'return',
  },
  transfers: {
    title: 'Transferências e RPS',
    description: 'Do envio à conferência: rastreabilidade entre as filiais.',
    action: 'Nova transferência',
    form: 'transfer',
  },
  drivers: {
    title: 'Motoristas',
    description: 'Cadastro e acompanhamento individual dos responsáveis pelas operações.',
    action: 'Cadastrar motorista',
  },
  vehicles: {
    title: 'Veículos',
    description: 'Placas e histórico operacional, sem vínculo fixo com o motorista.',
    action: 'Cadastrar veículo',
  },
  branches: {
    title: 'Cadastro de filiais',
    description: 'Unidades corporativas autorizadas para as operações.',
    action: 'Cadastrar filial',
  },
  'pallet-types': {
    title: 'Tipos de paletes',
    description: 'Modelos, unidades de medida e níveis mínimos de estoque.',
    action: 'Cadastrar tipo',
  },
  jacks: {
    title: 'Controle de paleteiras',
    description: 'Equipamentos identificados individualmente, com checklist e histórico.',
    action: 'Cadastrar paleteira',
  },
  collections: {
    title: 'Central de cobranças',
    description: 'Transforme pendências em acompanhamento, previsões e devoluções.',
    action: 'Gerar cobrança',
    form: 'collection',
  },
  discrepancies: {
    title: 'Divergências de recebimento',
    description: 'Quantidades em investigação, sem perda de rastreabilidade.',
    module: 'transfers',
  },
  history: {
    title: 'Histórico de movimentações',
    description: 'Razão de estoque: cada entrada, saída e estorno registrado.',
    module: 'stock',
  },
  audit: {
    title: 'Registro de auditoria',
    description: 'Rastreabilidade das operações e alterações administrativas.',
  },
  users: {
    title: 'Usuários e permissões',
    description: 'Acesso corporativo restrito, perfis e permissões individuais.',
    action: 'Cadastrar usuário',
    form: 'user',
  },
};
export function ModulePage({fixedType, transit=false}:{fixedType?:string; transit?:boolean}={}) {
  const matched = useParams();
  const type = fixedType || matched.module || '';
  const config = modules[type];
  const { user, open } = usePortal();
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState<string[]>([]);
  const [exportMenu, setExportMenu] = useState(false);
  const navigate = useNavigate();
  const search = useDeferredValue(params.get('q') || '');
  const page = Number(params.get('page')) || 1;
  const [direction, setDirection] = useState(params.get('direction') || '');
  const filters = {
    limit: user.preferences?.pageSize || 20,
    ...Object.fromEntries(params.entries()),
    ...(transit ? {status:'IN_TRANSIT'} : {}),
  };
  const { data, isPending, error } = useQuery({
    queryKey: ['list', type, { ...filters, q: search }],
    queryFn: () => api(`/list/${type}?${query({ ...filters, q: search })}`),
    enabled: !!config && can(user, config.module || type),
  });
  useEffect(() => {
    setSelected([]);
    setExportMenu(false);
  }, [type]);
  if (!config)
    return <Empty title="Página não encontrada" action={<Link to="/">Voltar ao início</Link>} />;
  const m = config.module || type;
  if (!can(user, m))
    return (
      <Empty title="Acesso restrito" description="Seu perfil não possui acesso a este módulo." />
    );
  const setFilter = (key: string, value: string) => {
    const p = new URLSearchParams(params);
    if (value) p.set(key, value);
    else p.delete(key);
    if (key !== 'page') p.delete('page');
    setParams(p, { replace: true });
    setSelected([]);
  };
  const rows = data?.rows || [];
  const filterKeys = ['q', 'from', 'to', 'status', 'direction'];
  const pendingOnly = type === 'users' && params.get('approval') === 'pending';
  const filtered = filterKeys.some(key => params.has(key));
  const clearFilters = () => {
    const next = new URLSearchParams(params);
    for (const key of [...filterKeys, 'page']) next.delete(key);
    setSelected([]);
    setParams(next, { replace: true });
  };
  const iconButton = (icon: React.ReactNode, title: string, action: () => void) => (
    <button className="icon-button" title={title} aria-label={title} onClick={action}>
      {icon}<span className="record-action-label">{title}</span>
    </button>
  );
  let columns: ColumnDef<any>[] = [];
  const actions = (r: any) => (
    <div className="row-actions">
      {['dispatches', 'transfers', 'returns'].includes(type) &&
        iconButton(<Eye size={16} />, 'Ver detalhes', () => open('detail', { ...r, module: type }))}
      {type === 'dispatches' &&
        r.pending > 0 &&
        can(user, 'returns', 'create') &&
        iconButton(<ArrowDownLeft size={16} />, 'Registrar devolução', () =>
          open('return', { kind: 'DRIVER', counterpartyId: r.driverId }),
        )}
      {type === 'transfers' &&
        r.status === 'IN_TRANSIT' &&
        can(user, 'transfers', 'create') &&
        iconButton(<Check size={16} />, 'Confirmar recebimento', () => open('receive', r))}
      {type === 'transfers' &&
        r.pending > 0 &&
        can(user, 'returns', 'create') &&
        iconButton(<ArrowDownLeft size={16} />, 'Registrar retorno da filial', () =>
          open('return', {
            kind: 'BRANCH',
            direction: r.originId === user.branchId ? 'INBOUND' : 'OUTBOUND',
            counterpartyId: r.originId === user.branchId ? r.destinationId : r.originId,
          }),
        )}
      {type === 'returns' &&
        r.status === 'IN_TRANSIT' &&
        (r.creditorId === user.branchId || can(user, 'returns', 'approve')) &&
        can(user, 'returns', 'create') &&
        iconButton(<Check size={16} />, 'Conferir retorno físico', () => open('returnReceive', r))}
      {['dispatches', 'transfers', 'returns'].includes(type) &&
        !['REVERSED', 'CANCELLED'].includes(r.status) &&
        (type !== 'returns' || r.status === 'RECEIVED') &&
        can(user, 'stock', 'reverse') &&
        iconButton(<RotateCcw size={15} />, 'Estornar movimentação', () => open('reverse', r))}
      {['drivers', 'vehicles', 'branches', 'pallet-types', 'jacks'].includes(type) &&
        can(user, type, 'edit') &&
        iconButton(<Edit3 size={16} />, 'Editar cadastro', () => open(type, r))}
      {type === 'drivers' &&
        iconButton(<FileText size={16} />, 'Extrato do motorista', () =>
          open('profile', { ...r, kind: 'drivers' }),
        )}
      {type === 'vehicles' &&
        iconButton(<FileText size={16} />, 'Histórico do veículo', () =>
          open('profile', { ...r, kind: 'vehicles' }),
        )}
      {type === 'jacks' &&
        can(user, 'jacks', 'create') &&
        iconButton(<ArrowUpRight size={16} />, 'Movimentar paleteira', () => open('jackMove', r))}
      {type === 'jacks' && iconButton(<QrCode size={16} />, 'Ver QR Code', () => open('qr', r))}
      {type === 'jacks' &&
        iconButton(<FileText size={16} />, 'Histórico do equipamento', () =>
          open('profile', { ...r, kind: 'jacks' }),
        )}
      {type === 'jacks' &&
        can(user, 'jacks', 'create') &&
        iconButton(<Clock3 size={16} />, 'Agendar manutenção', () =>
          open('maintenance', { jackId: r.id }),
        )}
      {['dispatches', 'transfers'].includes(type) &&
        !['CANCELLED', 'REVERSED'].includes(r.status) &&
        can(user, type, 'edit') &&
        iconButton(<Edit3 size={16} />, 'Editar campos autorizados', () =>
          open('edit-document', { ...r, module: type }),
        )}
      {['dispatches', 'transfers'].includes(type) &&
        !['CANCELLED', 'REVERSED', 'CLOSED'].includes(r.status) &&
        can(user, type, 'cancel') &&
        can(user, 'stock', 'reverse') &&
        iconButton(<X size={16} />, 'Cancelar documento', () =>
          open('cancel-document', { ...r, module: type }),
        )}
      {type === 'returns' &&
        r.status === 'PLANNED' &&
        can(user, 'returns', 'create') &&
        iconButton(<Send size={16} />, 'Confirmar expedição do retorno', () =>
          open('dispatch-return', r),
        )}
      {type === 'returns' &&
        ['PLANNED', 'IN_TRANSIT'].includes(r.status) &&
        can(user, 'returns', 'cancel') &&
        iconButton(<X size={16} />, 'Cancelar retorno', () => open('cancel-return', r))}
      {type === 'collections' &&
        iconButton(<Eye size={16} />, 'Ver cobrança', () => open('collectionDetail', r))}
      {type === 'collections' &&
        can(user, 'collections', 'edit') &&
        iconButton(<Edit3 size={16} />, 'Atualizar cobrança', () => open('collectionHistory', r))}
      {type === 'discrepancies' &&
        r.status === 'OPEN' &&
        can(user, 'transfers', 'approve') &&
        iconButton(<Check size={16} />, 'Resolver divergência', () => open('resolve', r))}
      {type === 'users' && can(user, 'users', 'users') && (
        <>
          {r.pendingApproval ? <button className="review-request" onClick={() => open('user', r)}><ShieldCheck size={16} aria-hidden="true"/> Revisar solicitação</button> : iconButton(<Edit3 size={16} />, 'Editar usuário', () => open('user', r))}
          {iconButton(<RotateCcw size={16} />, 'Redefinir acesso', () => open('userReset', r))}
          {r.mfaEnabled &&
            iconButton(<ShieldCheck size={16} />, 'Recuperar autenticador', () =>
              open('mfa-reset', r),
            )}
        </>
      )}
      {type === 'audit' && iconButton(<Eye size={16} />, 'Ver alterações', () => open('audit', r))}
    </div>
  );
  if (type === 'dispatches')
    columns = [
      column('code', 'CÓDIGO', (r) => (
        <strong>
          {r.code}
          <small>{date(r.date)}</small>
        </strong>
      )),
      column('name', 'MOTORISTA', (r) => (
        <span>
          {r.name}
          <small>{r.driver.carrier || '—'}</small>
        </span>
      )),
      column('plate', 'VEÍCULO', (r) => <span className="plate">{r.plate}</span>),
      column('document', 'DOCUMENTO'),
      column('quantity', 'ENTREGUES', (r) => number(r.quantity)),
      column('returned', 'DEVOLVIDOS', (r) => number(r.returned)),
      column('pending', 'PENDENTES', (r) => (
        <strong className={r.overdue ? 'text-red' : ''}>{number(r.pending)}</strong>
      )),
      column('dueDate', 'PRAZO', (r) => (
          <span>
            {date(r.dueDate)}
            {r.overdue && (
              <small className="text-red">
                {Math.ceil((Date.now() - +new Date(r.dueDate)) / 86400000)} dias em atraso
              </small>
            )}
          </span>
        ), true),
      column('status', 'SITUAÇÃO', (r) => <Badge status={r.status} overdue={r.overdue} />),
    ];
  if (type === 'transfers')
    columns = [
      column('code', 'CÓDIGO', (r) => (
        <strong>
          {r.code}
          <small>{date(r.date)}</small>
        </strong>
      )),
      column('rps', 'RPS'),
      column('origin', 'ORIGEM'),
      column('destination', 'DESTINO'),
      column('trailer', 'CARRETA', (r) => <span className="plate">{r.trailer || '—'}</span>),
      column('quantity', 'ENVIADOS', (r) => number(r.quantity)),
      column('received', 'RECEBIDOS', (r) => number(r.received)),
      column('pending', 'PENDENTES', (r) => <strong>{number(r.pending)}</strong>),
      column('status', 'SITUAÇÃO', (r) => <Badge status={r.status} />),
    ];
  if (type === 'returns')
    columns = [
      column('code', 'CÓDIGO', (r) => (
        <strong>
          {r.code}
          <small>{date(r.date)}</small>
        </strong>
      )),
      column('kind', 'RESPONSABILIDADE', (r) => (r.kind === 'DRIVER' ? 'Motorista' : 'Filial')),
      column('rps', 'RPS RETORNO'),
      column('vehicle', 'VEÍCULO'),
      column('good', 'BOAS', (r) =>
        number(r.allocations.reduce((s: number, a: any) => s + a.good, 0)),
      ),
      column('damaged', 'DANIFICADAS', (r) =>
        number(r.allocations.reduce((s: number, a: any) => s + a.damaged, 0)),
      ),
      column('checker', 'CONFERENTE'),
      column('status', 'SITUAÇÃO', (r) => <Badge status={r.status} />),
    ];
  if (type === 'drivers')
    columns = [
      column('name', 'MOTORISTA', (r) => (
        <strong>
          <span className="table-avatar">{r.name[0]}</span>
          {r.name}
        </strong>
      )),
      column('registration', 'CÓDIGO / MATRÍCULA'),
      column('carrier', 'TRANSPORTADORA'),
      column('phone', 'CONTATO'),
      column('active', 'SITUAÇÃO', (r) => <Badge status={r.active ? 'AVAILABLE' : 'RETIRED'} />),
    ];
  if (type === 'vehicles')
    columns = [
      column('plate', 'PLACA', (r) => <span className="plate">{r.plate}</span>),
      column('fleetCode', 'FROTA'),
      column('type', 'TIPO'),
      column('brand', 'MARCA'),
      column('model', 'MODELO'),
      column('carrier', 'TRANSPORTADORA'),
      column('active', 'SITUAÇÃO', (r) => <Badge status={r.active ? 'AVAILABLE' : 'RETIRED'} />),
    ];
  if (type === 'branches')
    columns = [
      column('code', 'CÓDIGO', (r) => <strong>{r.code}</strong>),
      column('name', 'FILIAL'),
      column('city', 'CIDADE'),
      column('state', 'UF'),
      column('contact', 'RESPONSÁVEL'),
      column('email', 'E-MAIL'),
      column('returnDays', 'PRAZO PADRÃO', (r) => `${r.returnDays} dias`),
      column('active', 'SITUAÇÃO', (r) => <Badge status={r.active ? 'AVAILABLE' : 'RETIRED'} />),
    ];
  if (type === 'pallet-types')
    columns = [
      column('code', 'CÓDIGO'),
      column('name', 'DESCRIÇÃO'),
      column('unit', 'UNIDADE'),
      column('dimensions', 'DIMENSÕES'),
      column('minimum', 'ESTOQUE MÍNIMO'),
      column('active', 'SITUAÇÃO', (r) => <Badge status={r.active ? 'AVAILABLE' : 'RETIRED'} />),
    ];
  if (type === 'jacks')
    columns = [
      column('code', 'EQUIPAMENTO', (r) => (
        <strong>
          {r.code}
          <small>Patrimônio {r.asset || 'não informado'}</small>
        </strong>
      )),
      column('type', 'TIPO'),
      column('brand', 'MARCA / MODELO', (r) => `${r.brand} ${r.model}`),
      column('location', 'LOCALIZAÇÃO'),
      column('responsible', 'RESPONSÁVEL'),
      column('withdrawnAt','RETIRADA',(r)=>date(r.withdrawnAt)), column('dueAt','DEVOLUÇÃO PREVISTA',(r)=>date(r.dueAt)),
      column('maintenanceDue', 'MANUTENÇÃO', (r) => date(r.maintenanceDue)),
      column('status', 'SITUAÇÃO', (r) => <Badge status={r.status} />),
    ];
  if (type === 'collections')
    columns = [
      column('subject', 'COBRANÇA', (r) => (
        <strong className="truncate">
          {r.subject}
          <small>{date(r.createdAt)}</small>
        </strong>
      )),
      column('responsible', 'RESPONSÁVEL'),
      column('nextDate', 'PRÓXIMA COBRANÇA', (r) => date(r.nextDate)),
      column('expectedDate', 'DEVOLUÇÃO PREVISTA', (r) => date(r.expectedDate)),
      column('status', 'SITUAÇÃO', (r) => <Badge status={r.status} />),
    ];
  if (type === 'discrepancies')
    columns = [
      column('id', 'OCORRÊNCIA', (r) => (
        <strong>
          {r.id.slice(0, 8)}
          <small>{date(r.createdAt)}</small>
        </strong>
      )),
      column('quantity', 'QUANTIDADE'),
      column('reason', 'MOTIVO'),
      column('dueDate', 'PRAZO', (r) => date(r.dueDate)),
      column('resolution', 'RESOLUÇÃO'),
      column('status', 'SITUAÇÃO', (r) => <Badge status={r.status} />),
    ];
  if (type === 'history')
    columns = [
      column('createdAt', 'DATA / HORA', (r) =>
        new Date(r.createdAt).toLocaleString('pt-BR', { timeZone: 'America/Bahia' }),
      ),
      column('kind', 'OPERAÇÃO'),
      column('location', 'LOCALIZAÇÃO', (r) => labels[r.location] || r.location),
      column('quantity', 'MOVIMENTO', (r) => (
        <strong className={r.quantity > 0 ? 'text-green' : 'text-red'}>
          {r.quantity > 0 ? '+' : ''}
          {number(r.quantity)}
        </strong>
      )),
      column('operationId', 'OPERAÇÃO DE ORIGEM', (r) => r.operationId.slice(0, 8)),
      column('note', 'OBSERVAÇÃO'),
    ];
  if (type === 'audit')
    columns = [
      column('createdAt', 'DATA / HORA', (r) =>
        new Date(r.createdAt).toLocaleString('pt-BR', { timeZone: 'America/Bahia' }),
      ),
      column('action', 'AÇÃO'),
      column('module', 'MÓDULO'),
      column('userId', 'USUÁRIO', (r) => r.userId?.slice(0, 8) || '—'),
      column('recordId', 'REGISTRO', (r) => r.recordId?.slice(0, 20) || '—'),
      column('justification', 'JUSTIFICATIVA'),
    ];
  if (type === 'users')
    columns = [
      column('name', 'COLABORADOR', (r) => (
        <strong>
          {r.name}
          <small>{r.email}</small>
        </strong>
      )),
      column('username', 'LOGIN'),
      column('role', 'PERFIL', (r) => roleNames[r.role]),
      column('branch', 'FILIAL', (r) => r.branch.code),
      column('department', 'SETOR'),
      column('active', 'SITUAÇÃO', (r) => r.pendingApproval ? <span className="approval-status"><Clock3 size={14}/> Aguardando aprovação</span> : <Badge status={r.active ? 'AVAILABLE' : 'RETIRED'} />),
      column('mustChangePassword', 'PRIMEIRO ACESSO', (r) =>
        r.mustChangePassword ? 'Pendente' : 'Concluído',
      ),
    ];
  if (type === 'compensations')
    columns = [
      column('createdAt', 'DATA', (r) => date(r.createdAt)),
      column('quantity', 'QUANTIDADE'),
      column('note', 'JUSTIFICATIVA'),
      column('status', 'SITUAÇÃO', (r) => <Badge status={r.status} />),
      column('approval', 'APROVAÇÃO', (r) =>
        r.status === 'PENDING' && can(user, 'transfers', 'approve') ? (
          <Button variant="ghost" onClick={() => open('compensationApprove', r)}>
            Conferir e aprovar
          </Button>
        ) : null,
      ),
    ];
  columns.push(column('actions', 'AÇÕES', actions));
  if (can(user, 'reports', 'export') && !['users', 'branches', 'pallet-types'].includes(type))
    columns.unshift({
      ...column('select', ''),
      id: 'select',
      header: ContentHeader,
      meta: {renderRow:(row)=>(
        <input type="checkbox" aria-label={`Selecionar registro ${row.code || row.name || row.id}`}
          checked={selected.includes(row.id)}
          onChange={e=>setSelected(e.target.checked ? [...selected,row.id] : selected.filter(id=>id!==row.id))}/>
      ), headerContent: (
        <input
          type="checkbox"
          aria-label="Selecionar todos nesta página"
          checked={rows.length > 0 && selected.length === rows.length}
          onChange={(e) => setSelected(e.target.checked ? rows.map((r: any) => r.id) : [])}
        />
      )},
    });
  return (
    <>
      <Heading
        title={transit ? 'Paletes em trânsito' : config.title}
        description={config.description}
        action={
          config.action &&
          can(user, m, type === 'users' ? 'users' : 'create') &&
          (!['branches', 'pallet-types'].includes(type) ||
            ['ADMIN', 'SUPERADMIN'].includes(user.role)) ? (
            <Button onClick={() => open(config.form || type)}>
              <Plus size={17} />
              {config.action}
            </Button>
          ) : null
        }
      />
      {type === 'transfers' && can(user, 'transfers', 'approve') && (
        <div className="advanced-actions">
          <Button variant="secondary" onClick={() => open('incoming-transfer')}>
            Registrar envio de outra filial para nossa unidade
          </Button>
          <Button
            variant="secondary"
            onClick={() => open('return', { kind: 'BRANCH', direction: 'OUTBOUND' })}
          >
            Devolver paletes a outra filial
          </Button>
        </div>
      )}
      {type === 'jacks' && (
        <div className="advanced-actions">
          <Button variant="secondary" onClick={() => open('scan')}>
            <QrCode size={17} /> Ler QR Code
          </Button>
          <Link className="button secondary" to="/maintenance">
            Ordens de manutenção
          </Link>
        </div>
      )}
      {type === 'transfers' && !transit && (
        <div className="tabs">
          {[
            ['', 'Todas'],
            ['sent', 'Enviadas'],
            ['received', 'Recebidas'],
            ['transit', 'Em trânsito'],
          ].map(([v, l]) => (
            <button
              key={v}
              className={
                (
                  v === 'transit'
                    ? params.get('status') === 'IN_TRANSIT'
                    : (params.get('direction') || '') === v && params.get('status') !== 'IN_TRANSIT'
                )
                  ? 'active'
                  : ''
              }
              onClick={() => {
                const p = new URLSearchParams(params);
                p.delete('page');
                p.delete('direction');
                p.delete('status');
                if (v === 'transit') p.set('status', 'IN_TRANSIT');
                else if (v) p.set('direction', v);
                setParams(p);
              }}
            >
              {l}
            </button>
          ))}
          <Link to="/balances">Saldo por filial</Link>
          <Link to="/discrepancies">Divergências</Link>
        </div>
      )}
      {type === 'users' && can(user, 'users', 'users') && <section className="approval-overview" aria-labelledby="approval-heading">
        <div className="approval-symbol"><ShieldCheck size={28} aria-hidden="true"/></div>
        <div><h2 id="approval-heading">Solicitações de acesso</h2>
          <p role="status">{data?.pendingCount == null ? (error ? 'Contagem indisponível.' : 'Consultando solicitações…') :
            data.pendingCount === 0 ? 'Nenhuma solicitação aguardando aprovação.' :
            data.pendingCount === 1 ? '1 pessoa aguarda aprovação.' : data.pendingCount + ' pessoas aguardam aprovação.'}</p>
        </div>
        <button type="button" className="review-request" aria-pressed={pendingOnly}
          onClick={() => setFilter('approval', pendingOnly ? '' : 'pending')}>
          {pendingOnly ? 'Ver todos os usuários' : 'Ver solicitações'}<ArrowRight size={16}/></button>
      </section>}
      <ErrorMessage error={error} />
      <section className="panel data-panel">
        <div className="table-toolbar register-toolbar">
          <div className="table-search">
            <Search size={17} />
            <input
              aria-label="Buscar registros"
              placeholder={
                type === 'users' ? 'Buscar nome, matrícula ou e-mail' : type === 'transfers'
                  ? 'Buscar RPS, carreta, motorista...'
                  : 'Buscar código, nome, placa ou documento...'
              }
              value={params.get('q') || ''}
              onChange={(e) => setFilter('q', e.target.value)}
            />
          </div>
          <div className="table-tools">
            {!transit && ['dispatches', 'transfers', 'returns'].includes(type) && (
              <Select
                aria-label="Filtrar situação"
                value={params.get('status') || ''}
                onChange={(e) => setFilter('status', e.target.value)}
              >
                <option value="">Todas as situações</option>
                {[
                  'OPEN',
                  'PARTIAL',
                  'CLOSED',
                  'IN_TRANSIT',
                  'DISCREPANCY',
                  'RECEIVED',
                  'REVERSED',
                ].map((s) => (
                  <option key={s} value={s}>
                    {labels[s]}
                  </option>
                ))}
              </Select>
            )}
            {['dispatches', 'transfers', 'history', 'audit'].includes(type) && (
              <div className="register-dates">
                <Field label="Data inicial">
                <input
                  type="date"
                  title="Data inicial"
                  aria-label="Data inicial"
                  value={params.get('from')?.slice(0, 10) || ''}
                  onChange={(e) => setFilter('from', e.target.value ? iso(e.target.value) : '')}
                />
                </Field>
                <Field label="Data final">
                <input
                  type="date"
                  title="Data final"
                  aria-label="Data final"
                  value={params.get('to')?.slice(0, 10) || ''}
                  onChange={(e) => setFilter('to', e.target.value ? iso(e.target.value, true) : '')}
                />
                </Field>
              </div>
            )}
            {selected.length > 0 && (
              <span className="selected-count">{selected.length} selecionados</span>
            )}
            {can(user, 'reports', 'export') &&
              !['users', 'branches', 'pallet-types'].includes(type) && (
                <div className="export-menu-wrap">
                  <Button variant="secondary" aria-expanded={exportMenu} onClick={() => setExportMenu(!exportMenu)}>
                    <Download size={16} />
                    Exportar
                  </Button>
                  {exportMenu && (
                    <div className="export-menu">
                      {['xlsx', 'pdf', 'csv'].map((format) => (
                        <a
                          key={format}
                          href={`/api/reports/export?${query({ ...filters, report: type, format, ...(selected.length ? { ids: selected.join(',') } : {}) })}`}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => setExportMenu(false)}
                        >
                          {format.toUpperCase()}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}
          </div>
        </div>
        <DataTable
          columns={columns}
          pageSize={Number(filters.limit)}
          rows={rows}
          total={data?.total || 0}
          page={page}
          onPage={(p) => setFilter('page', String(p))}
          loading={isPending}
          empty={error ? <></> : filtered ? <Empty title="Nenhum registro atende aos filtros" description="" action={<Button variant="secondary" onClick={clearFilters}>Limpar filtros</Button>}/> : pendingOnly ? <Empty title="Solicitações em dia" description="Os novos pedidos de acesso aparecerão aqui."/> : undefined}
          sort={{key: params.get('sort') || 'date', direction: params.get('order') === 'asc' ? 'asc' : 'desc'}}
          onSort={(key) => {
            const p = new URLSearchParams(params);
            p.set('sort', key);
            p.set('order', params.get('sort') === key && params.get('order') === 'asc' ? 'desc' : 'asc');
            p.delete('page');
            setSelected([]);
            setParams(p);
          }}
        />
      </section>
    </>
  );
}
export function PendingPage({ activities = false }: { activities?: boolean }) {
  const { user, open } = usePortal();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const {
    data: all = [],
    isPending,
    error,
  } = useQuery({
    queryKey: ['obligations', 'driver', params.toString()],
    queryFn: () =>
      api(`/obligations?${query({ ...Object.fromEntries(params.entries()), kind: 'DRIVER' })}`),
  });
  const obs = all.filter(
    (o: any) =>
      (!params.get('overdue') || o.overdue) &&
      (!search ||
        `${o.counterparty} ${o.plate} ${o.document}`.toLowerCase().includes(search.toLowerCase())),
  );
  const grouped = Object.values(
    obs.reduce((g: any, o: any) => {
      g[o.counterpartyId] ||= {
        id: o.counterpartyId,
        name: o.counterparty,
        total: 0,
        returned: 0,
        pending: 0,
        overdue: 0,
        plates: new Set(),
        last: o.createdAt,
      };
      const r = g[o.counterpartyId];
      r.total += o.confirmed;
      r.returned += o.settled;
      r.pending += o.pending;
      if (o.overdue) r.overdue += o.pending;
      r.plates.add(o.plate);
      return g;
    }, {}),
  ) as any[];
  if (activities) return <ActivitiesPage />;
  return (
    <>
      <Heading
        title="Pendências de motoristas"
        description="Responsabilidade registrada na saída, mesmo quando o retorno utiliza outro veículo."
        action={
          can(user, 'returns', 'create') ? (
            <Button onClick={() => open('return')}>
              <ArrowDownLeft size={17} />
              Registrar devolução
            </Button>
          ) : null
        }
      />
      <div className="summary-grid">
        {[
          {
            label: 'Paletes pendentes',
            value: all.reduce((s: number, o: any) => s + o.pending, 0),
          },
          {
            label: 'Paletes em atraso',
            value: all
              .filter((o: any) => o.overdue)
              .reduce((s: number, o: any) => s + o.pending, 0),
          },
          {
            label: 'Motoristas com pendência',
            value: new Set(all.filter((o: any) => o.pending > 0).map((o: any) => o.counterpartyId))
              .size,
          },
          { label: 'Total devolvido', value: all.reduce((s: number, o: any) => s + o.settled, 0) },
        ].map((c) => (
          <div className="summary-card" key={c.label}>
            <span>{c.label}</span>
            <strong>{number(c.value)}</strong>
          </div>
        ))}
      </div>
      <ErrorMessage error={error} />
      <section className="panel">
        <div className="table-toolbar">
          <div className="table-search">
            <Search size={16} />
            <input
              aria-label="Buscar pendências"
              placeholder="Buscar motorista, placa ou código..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={!!params.get('overdue')}
              onChange={(e) => {
                const p = new URLSearchParams(params);
                if (e.target.checked) p.set('overdue', 'true');
                else p.delete('overdue');
                setParams(p);
              }}
            />
            Somente vencidas
          </label>
        </div>
        {isPending ? (
          <Skeleton />
        ) : (
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Pendências por motorista">
            <table>
              <thead>
                <tr>
                  <th>Motorista</th>
                  <th>Veículos utilizados</th>
                  <th>Entregues</th>
                  <th>Devolvidos</th>
                  <th>Pendentes</th>
                  <th>Em atraso</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {grouped.map((r) => (
                  <tr key={r.id}>
                    <td className="strong">
                      <span className="table-avatar">{r.name?.[0]}</span>
                      {r.name}
                    </td>
                    <td>{[...r.plates].join(', ')}</td>
                    <td>{number(r.total)}</td>
                    <td>{number(r.returned)}</td>
                    <td className="strong">{number(r.pending)}</td>
                    <td className="text-red">{number(r.overdue)}</td>
                    <td>
                      <div className="row-actions">
                        <a
                          title="Extrato em PDF"
                          className="icon-button"
                          href={`/api/reports/export?${query({ report: 'obligations', format: 'pdf', kind: 'DRIVER', counterpartyId: r.id })}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Download size={16} />
                        </a>
                        {can(user, 'returns', 'create') && (
                          <button
                            className="icon-button"
                            title="Registrar devolução"
                            onClick={() => open('return', { kind: 'DRIVER', counterpartyId: r.id })}
                          >
                            <ArrowDownLeft size={16} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!grouped.length && <Empty />}
          </div>
        )}
      </section>
      <section className="panel detail-obligations">
        <div className="panel-heading">
          <div>
            <h3>Documentos e prazos</h3>
            <p>Uma pendência por movimentação original</p>
          </div>
        </div>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Documentos e prazos">
          <table>
            <thead>
              <tr>
                <th>Documento</th>
                <th>Motorista</th>
                <th>Tipo</th>
                <th>Prazo</th>
                <th>Pendente</th>
                <th>Situação</th>
              </tr>
            </thead>
            <tbody>
              {obs
                .filter((o: any) => o.pending > 0)
                .map((o: any) => (
                  <tr key={o.id}>
                    <td className="strong">{o.document}</td>
                    <td>{o.counterparty}</td>
                    <td>{o.palletType.name}</td>
                    <td>
                      {date(o.dueDate)}
                      {o.days > 0 && <small className="text-red">{o.days} dias em atraso</small>}
                    </td>
                    <td className="strong">{number(o.pending)}</td>
                    <td>
                      <Badge status={o.status} overdue={o.overdue} />
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          {!obs.some((o: any) => o.pending > 0) && <Empty title="Nenhuma pendência em aberto" />}
        </div>
      </section>
    </>
  );
}
function ActivitiesPage() {
  const { user, open } = usePortal();
  const { data: a } = useQuery({
    queryKey: ['my-adjustments'],
    queryFn: () => api('/list/adjustments?limit=100'),
  });
  const { data: c } = useQuery({
    queryKey: ['my-collections'],
    queryFn: () => api('/list/collections?limit=100'),
  });
  const tasks = [
    ...(a?.rows || [])
      .filter((r: any) => r.userId === user.id && r.status === 'PENDING')
      .map((r: any) => ({
        ...r,
        title: `Ajuste de ${r.quantity} paletes`,
        description: r.reason,
        action: 'approve',
      })),
    ...(c?.rows || [])
      .filter(
        (r: any) =>
          (r.userId === user.id || r.responsible === user.name) && r.status !== 'RESOLVED',
      )
      .map((r: any) => ({
        ...r,
        title: r.subject,
        description: `Próxima cobrança: ${date(r.nextDate)}`,
        action: 'collectionHistory',
      })),
  ];
  return (
    <>
      <Heading
        title="Minhas atividades"
        description="Solicitações e cobranças sob sua responsabilidade."
      />
      <section className="panel task-list">
        {tasks.map((t) => (
          <button key={t.id} onClick={() => open(t.action, t)}>
            <div>
              <strong>{t.title}</strong>
              <p>{t.description}</p>
            </div>
            <Badge status={t.status} />
            <ChevronRight size={17} />
          </button>
        ))}
        {!tasks.length && <Empty title="Nenhuma atividade pendente" />}
      </section>
    </>
  );
}
export function BalancesPage() {
  const { open } = usePortal();
  const [params] = useSearchParams();
  const [asOf, setAsOf] = useState(params.get('asOf') || '');
  const [search, setSearch] = useState('');
  const {
    data: all = [],
    isPending,
    error,
  } = useQuery({
    queryKey: ['balances', asOf, params.get('palletTypeId')],
    queryFn: () =>
      api(
        `/balances?${query({ asOf: asOf ? iso(asOf, true) : '', palletTypeId: params.get('palletTypeId') })}`,
      ),
  });
  const rows = all.filter(
    (b: any) =>
      (!params.get('branch') || b.id === params.get('branch')) &&
      (!search || `${b.code} ${b.name}`.toLowerCase().includes(search.toLowerCase())),
  );
  return (
    <>
      <Heading
        title="Saldo por filial"
        description="Saldos brutos separados. Trânsito e divergências não são baixados antecipadamente."
        action={
          <>
            <Link className="button secondary" to="/compensations">
              Compensações
            </Link>
            <Link className="button" to="/transfers">
              <Truck size={17} />
              Ver transferências
            </Link>
          </>
        }
      />
      <div className="summary-grid">
        {[
          {
            label: 'A receber de outras filiais',
            value: all.reduce((s: number, b: any) => s + b.receivable, 0),
          },
          {
            label: 'SSA deve a outras filiais',
            value: all.reduce((s: number, b: any) => s + b.payable, 0),
          },
          {
            label: 'Quantidade vencida',
            value: all.reduce((s: number, b: any) => s + b.overdue, 0),
          },
          { label: 'Filiais devedoras', value: all.filter((b: any) => b.receivable > 0).length },
        ].map((c) => (
          <div className="summary-card" key={c.label}>
            <span>{c.label}</span>
            <strong>{number(c.value)}</strong>
          </div>
        ))}
      </div>
      <ErrorMessage error={error} />
      <section className="panel">
        <div className="table-toolbar">
          <div className="table-search">
            <Search size={17} />
            <input
              aria-label="Buscar filial"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar filial..."
            />
          </div>
          <Field label="Saldo histórico até">
            <input
              type="date"
              max={today()}
              value={asOf}
              onChange={(e) => setAsOf(e.target.value)}
            />
          </Field>
          <a
            className="button secondary"
            href={`/api/reports/export?${query({ report: 'balances', format: 'xlsx', asOf: asOf ? iso(asOf, true) : '' })}`}
          >
            <Download size={16} />
            Exportar
          </a>
        </div>
        {isPending ? (
          <Skeleton />
        ) : (
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Saldo entre filiais">
            <table>
              <thead>
                <tr>
                  <th>Filial</th>
                  <th>Enviados</th>
                  <th>Devolvidos</th>
                  <th>Deve a SSA</th>
                  <th>SSA deve</th>
                  <th>Aguardando / divergência</th>
                  <th>Vencidos</th>
                  <th>RPS em aberto</th>
                  <th>Em trânsito</th>
                  <th>Em investigação</th>
                  <th>Último envio</th>
                  <th>Último retorno</th>
                  <th>Última cobrança</th>
                  <th>Próximo prazo</th>
                  <th>Responsável</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((b: any) => (
                  <tr key={b.id}>
                    <td>
                      <strong>
                        {b.code}
                        <small>
                          {b.name} · {b.city}/{b.state}
                        </small>
                      </strong>
                    </td>
                    <td>{number(b.sent)}</td>
                    <td>{number(b.returned)}</td>
                    <td className="strong text-red">{number(b.receivable)}</td>
                    <td className="strong">{number(b.payable)}</td>
                    <td>
                      {b.awaiting === null ? 'Consulta atual no módulo RPS' : number(b.awaiting)}
                    </td>
                    <td>{number(b.overdue)}</td>
                    <td>{number(b.open)}</td>
                    <td>{number(b.inTransit)}</td>
                    <td>{number(b.divergent)}</td>
                    <td>{date(b.lastSent)}</td>
                    <td>{date(b.lastReturn)}</td>
                    <td>{date(b.lastCollection)}</td>
                    <td>{date(b.nextDue)}</td>
                    <td>{b.responsible || '—'}</td>
                    <td>
                      <button className="text-button" onClick={() => open('statement', b)}>
                        Ver extrato <ArrowUpRight size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  {['sent', 'returned', 'receivable', 'payable'].map((k) => (
                    <td key={k}>{number(rows.reduce((s: number, b: any) => s + b[k], 0))}</td>
                  ))}
                  <td colSpan={11} />
                </tr>
              </tfoot>
            </table>
            {!rows.length && (
              <Empty
                title="Cadastre as filiais da sua operação"
                description="Utilize apenas os códigos e dados da base corporativa autorizada."
                action={
                  <Link className="text-link" to="/branches">
                    Cadastrar filiais <ArrowRight size={15} />
                  </Link>
                }
              />
            )}
          </div>
        )}
      </section>
    </>
  );
}
export function StockPage() {
  const { user, open } = usePortal();
  const {
    data: stock = [],
    isPending,
    error,
  } = useQuery({ queryKey: ['stock'], queryFn: () => api('/stock') });
  const { data: adjustments } = useQuery({
    queryKey: ['adjustments'],
    queryFn: () => api('/list/adjustments?limit=100'),
  });
  const [page, setPage] = useState(1);
  const rows = adjustments?.rows || [];
  return (
    <>
      <Heading
        title="Estoque de paletes"
        description="Localização física, estado de conservação e obrigação de devolução acompanhados separadamente."
        action={
          can(user, 'stock', 'adjust') ? (
            <Button onClick={() => open('adjustment')}>
              <Plus size={17} />
              Entrada, inventário ou ajuste
            </Button>
          ) : null
        }
      />
      <div className="summary-grid">
        {['AVAILABLE', 'DRIVER', 'TRANSIT', 'QUARANTINE'].map((location) => (
          <div className="summary-card" key={location}>
            <span>{labels[location]}</span>
            <strong>
              {number(
                stock
                  .filter((s: any) => s.location === location)
                  .reduce((a: number, s: any) => a + s.quantity, 0),
              )}
            </strong>
          </div>
        ))}
      </div>
      <ErrorMessage error={error} />
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h3>Posição por tipo e localização</h3>
            <p>O estoque disponível só muda por uma movimentação confirmada</p>
          </div>
          <Link className="text-link" to="/pallet-types">
            Tipos de paletes <ArrowRight size={15} />
          </Link>
        </div>
        {isPending ? (
          <Skeleton />
        ) : (
          <div className="table-scroll" tabIndex={0} role="region" aria-label="Estoque físico">
            <table>
              <thead>
                <tr>
                  <th>Tipo de palete</th>
                  <th>Localização / estado</th>
                  <th>Quantidade</th>
                  <th>Estoque mínimo</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {stock.map((s: any) => (
                  <tr key={s.id}>
                    <td className="strong">
                      {s.palletType.name}
                      <small>{s.palletType.code}</small>
                    </td>
                    <td>{labels[s.location] || s.location}</td>
                    <td className="strong">{number(s.quantity)}</td>
                    <td>{s.location === 'AVAILABLE' ? number(s.palletType.minimum) : '—'}</td>
                    <td>
                      {s.location === 'AVAILABLE' && s.quantity < s.palletType.minimum ? (
                        <span className="badge red">Abaixo do mínimo</span>
                      ) : (
                        <Badge status={s.location} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!stock.length && (
              <Empty
                title="Prepare o estoque da operação"
                description="Cadastre os tipos de paletes e solicite a entrada do estoque físico inicial. A aprovação cria a primeira movimentação."
              />
            )}
          </div>
        )}
      </section>
      <section className="panel detail-obligations">
        <div className="panel-heading">
          <div>
            <h3>Solicitações de ajuste e inventário</h3>
            <p>Contagens, justificativas e aprovação responsável</p>
          </div>
        </div>
        <DataTable
          columns={[
            column('createdAt', 'DATA', (r) => date(r.createdAt)),
            column('kind', 'TIPO', (r) => labels[r.kind]),
            column('quantity', 'DIFERENÇA', (r) => `${r.quantity > 0 ? '+' : ''}${r.quantity}`),
            column('recorded', 'REGISTRADO'),
            column('counted', 'CONTADO'),
            column('reason', 'JUSTIFICATIVA'),
            column('status', 'SITUAÇÃO', (r) => <Badge status={r.status} />),
            column('actions', 'AÇÃO', (r) =>
              r.status === 'PENDING' && can(user, 'stock', 'approve') ? (
                <Button variant="ghost" onClick={() => open('approve', r)}>
                  Conferir e aprovar
                </Button>
              ) : null,
            ),
          ]}
          rows={rows.slice((page - 1) * 20, page * 20)}
          total={rows.length}
          page={page}
          onPage={setPage}
        />
      </section>
      <div className="notice">
        <ShieldCheck size={19} />
        <span>
          Uma obrigação não representa estoque físico disponível. Paleteiras são equipamentos
          individuais e possuem controle próprio.
        </span>
      </div>
    </>
  );
}
const reports = [
  ['dispatches', 'Saídas de paletes'],
  ['returns', 'Devoluções de paletes'],
  ['obligations', 'Pendências de motoristas e filiais'],
  ['transfers', 'Transferências e RPS'],
  ['balances', 'Saldo devedor por filial'],
  ['stock', 'Estoque físico'],
  ['adjustments', 'Inventários e ajustes'],
  ['history', 'Razão de movimentações'],
  ['discrepancies', 'Divergências de recebimento'],
  ['collections', 'Histórico de cobranças'],
  ['jacks', 'Controle de paleteiras'],
  ['audit', 'Auditoria operacional'],
  ['imports', 'Histórico de importações'],
];
export function ReportsPage() {
  const { user } = usePortal();
  const [report, setReport] = useState('dispatches'),
    [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [kind, setKind] = useState('DRIVER');
  return (
    <>
      <Heading
        title="Relatórios operacionais"
        description="Informação para conferir, acompanhar e decidir. Exportações respeitam suas permissões."
      />
      <div className="reports-layout">
        <section className="panel report-list">
          {reports
            .filter(([id]) =>
              can(
                user,
                id === 'obligations'
                  ? 'dispatches'
                  : id === 'balances' || id === 'discrepancies'
                    ? 'transfers'
                    : id === 'history' || id === 'adjustments'
                      ? 'stock'
                      : id,
              ),
            )
            .map(([id, name]) => (
              <button
                key={id}
                className={report === id ? 'active' : ''}
                aria-pressed={report === id}
                onClick={() => setReport(id)}
              >
                <FileText size={18} />
                <span>{name}</span>
                <ChevronRight size={15} />
              </button>
            ))}
        </section>
        <section className="panel report-builder">
          <div className="report-icon">
            <FileText size={32} />
          </div>
          <h2>{reports.find(([id]) => id === report)?.[1]}</h2>
          <p className="muted">Defina os filtros e escolha o formato de exportação.</p>
          <div className="form-grid">
            <Field label="Data inicial">
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="Data final">
              <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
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
            {[
              ['xlsx', 'Excel', 'Planilha para análise'],
              ['pdf', 'PDF', 'Documento para conferência'],
              ['csv', 'CSV', 'Dados em formato aberto'],
            ].map(([format, label, hint]) => (
              <a
                key={format}
                href={`/api/reports/export?${query({ report, format, from: from ? iso(from) : '', to: to ? iso(to, true) : '', kind: report === 'obligations' ? kind : undefined })}`}
                target="_blank"
                rel="noreferrer"
              >
                <Download size={22} />
                <strong>{label}</strong>
                <small>{hint}</small>
              </a>
            ))}
          </div>
          <div className="notice">
            <Printer size={19} />
            <span>
              Para imprimir, abra o relatório PDF e utilize a impressão do navegador. Os relatórios
              incluem filial, período, data de emissão e responsável.
            </span>
          </div>
        </section>
      </div>
    </>
  );
}
export function ImportPage() {
  const { user, refresh } = usePortal();
  const { toast } = useFeedback();
  const [file, setFile] = useState<File | null>(null),
    [workbook, setWorkbook] = useState<any>(null),
    [sheet, setSheet] = useState(''),
    [target, setTarget] = useState('drivers'),
    [mapping, setMapping] = useState<Record<string, number>>({}),
    [batch, setBatch] = useState<any>(null),
    [busy, setBusy] = useState(false),
    [skip, setSkip] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [cutoff, setCutoff] = useState('');
  const { data: history } = useQuery({
    queryKey: ['imports'],
    queryFn: () => api('/list/imports?limit=20'),
  });
  const load = async (f?: File) => {
    if (!f) return;
    setFile(f);
    setBatch(null);
    setWorkbook(null);
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', f);
      const wb = await api('/imports/sheets', { method: 'POST', body: form });
      setWorkbook(wb);
      setSheet(wb.sheets[0]?.name || '');
      setMapping({});
    } catch (e: any) {
      toast(e.message, true);
    } finally {
      setBusy(false);
    }
  };
  const current = workbook?.sheets.find((s: any) => s.name === sheet);
  const headers = current?.preview?.[0] || [];
  const targetNames: Record<string, string> = {
    drivers: 'Cadastro de motoristas',
    vehicles: 'Cadastro de veículos',
    branches: 'Cadastro de filiais',
    'pallet-types': 'Tipos de paletes',
    stock: 'Estoque físico inicial',
    'driver-balances': 'Pendências iniciais de motoristas',
    'branch-balances': 'Pendências iniciais de filiais',
  };
  return (
    <>
      <Heading
        title="Importação de planilhas"
        description="Migração com prévia, mapeamento de colunas e confirmação auditável."
      />
      <div className="notice amber">
        <AlertCircle size={19} />
        <span>
          A planilha fornecida está criptografada. Utilize uma cópia .xlsx desbloqueada. Para
          implantação, cadastre as referências e defina uma única data de corte; os saldos iniciais
          não devem ser importados junto ao histórico que os originou.
        </span>
      </div>
      <div className="import-steps">
        {[
          'Selecionar arquivo',
          'Associar colunas',
          'Validar registros',
          'Confirmar importação',
        ].map((s, i) => (
          <div
            className={
              i === 0 ||
              (i === 1 && workbook) ||
              (i === 2 && batch) ||
              (i === 3 && batch?.status === 'COMMITTED')
                ? 'active'
                : ''
            }
            key={s}
          >
            <b>{i + 1}</b>
            <span>{s}</span>
          </div>
        ))}
      </div>
      <section className="panel import-panel">
        <label
          className="upload-zone"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            load(e.dataTransfer.files[0]);
          }}
        >
          <FileSpreadsheet size={32} />
          <strong>
            {busy
              ? 'Processando arquivo...'
              : file?.name || 'Selecione ou arraste o arquivo'}
          </strong>
          <small>XLSX, XLS, XLSM ou CSV · até 10 MB · 10.000 linhas por lote</small>
          <input
            aria-label="Selecionar planilha"
            type="file"
            accept=".xlsx,.xls,.xlsm,.csv"
            disabled={busy || !can(user, 'imports', 'import')}
            onChange={(e) => load(e.target.files?.[0])}
          />
        </label>
        {workbook && (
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
                  {workbook.sheets.map((s: any) => (
                    <option key={s.name} value={s.name}>
                      {s.name} · {Math.max(0, s.rows - 1)} registros
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Destino dos registros">
                <Select
                  value={target}
                  onChange={(e) => {
                    setTarget(e.target.value);
                    setMapping({});
                    setBatch(null);
                  }}
                >
                  {Object.entries(targetNames).map(([v, l]) => (
                    <option value={v} key={v}>
                      {l}
                    </option>
                  ))}
                </Select>
              </Field>
              {['stock', 'driver-balances', 'branch-balances'].includes(target) && (
                <Field label="Data de corte da implantação">
                  <input
                    type="date"
                    value={cutoff}
                    max={today()}
                    required
                    onChange={(e) => {
                      setCutoff(e.target.value);
                      setBatch(null);
                    }}
                  />
                </Field>
              )}
            </div>
            <h3>Prévia da aba selecionada</h3>
            <div className="table-scroll import-preview" tabIndex={0} role="region" aria-label="Prévia da planilha">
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
            <h3>Associar colunas aos campos</h3>
            <p className="muted">
              A primeira linha da aba é utilizada como cabeçalho. Campos com * são obrigatórios.
            </p>
            <div className="form-grid">
              {workbook.fields[target].map((field: string) => (
                <Field
                  key={field}
                  label={`${field}${workbook.required[target].includes(field) ? ' *' : ''}`}
                >
                  <Select
                    aria-label={`Mapear ${field}`}
                    value={mapping[field] ?? -1}
                    onChange={(e) => {
                      setMapping({ ...mapping, [field]: Number(e.target.value) });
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
              <span className="muted">O banco operacional é preservado durante a prévia.</span>
              <Button
                busy={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    const form = new FormData();
                    form.append('file', file!);
                    form.append('sheet', sheet);
                    form.append('target', target);
                    form.append('mapping', JSON.stringify(mapping));
                    if (cutoff) form.append('cutoff', iso(cutoff, true));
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
            <h3>Resultado da validação</h3>
            <div className="summary-grid">
              <div className="summary-card">
                <span>Registros lidos</span>
                <strong>{batch.total}</strong>
              </div>
              <div className="summary-card">
                <span>Registros válidos</span>
                <strong className="text-green">{batch.valid}</strong>
              </div>
              <div className="summary-card">
                <span>Erros identificados</span>
                <strong className="text-red">{batch.errors.length}</strong>
              </div>
            </div>
            {batch.errors.length > 0 && (
              <div className="error-list">
                {batch.errors.map((e: any, i: number) => (
                  <p key={i}>
                    Linha {e.row}: {e.message}
                  </p>
                ))}
              </div>
            )}
            {batch.status !== 'COMMITTED' ? (
              <>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={skip}
                    onChange={(e) => setSkip(e.target.checked)}
                  />
                  Ignorar as linhas inválidas e manter o relatório de erros
                </label>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  Conferi o mapeamento, as quantidades e a data de corte; autorizo a importação.
                </label>
                <Button
                  busy={busy}
                  disabled={!confirmed || !batch.valid || !can(user, 'imports', 'approve')}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      const r = await save(`/imports/${batch.id}/commit`, { skipInvalid: skip });
                      setBatch({ ...batch, status: 'COMMITTED' });
                      await refresh();
                      toast(`${r.imported} registros importados; ${r.skipped} ignorados.`);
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
            ) : (
              <div className="notice green">
                <CheckCircle2 size={19} />
                Importação concluída e registrada na auditoria.
              </div>
            )}
          </div>
        )}
      </section>
      <section className="panel detail-obligations">
        <div className="panel-heading">
          <h3>Histórico de importações</h3>
        </div>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Histórico de importações">
          <table>
            <thead>
              <tr>
                <th>Arquivo</th>
                <th>Aba</th>
                <th>Destino</th>
                <th>Data de corte</th>
                <th>Importados</th>
                <th>Situação</th>
              </tr>
            </thead>
            <tbody>
              {history?.rows?.map((b: any) => (
                <tr key={b.id}>
                  <td>
                    {b.filename}
                    <small>{date(b.createdAt)}</small>
                  </td>
                  <td>{b.sheet}</td>
                  <td>{targetNames[b.target]}</td>
                  <td>{date(b.cutoff)}</td>
                  <td>{b.imported}</td>
                  <td>
                    <Badge status={b.status} />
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
export function SettingsPage() {
  const { refresh } = usePortal();
  const { toast } = useFeedback();
  const {
    data: s,
    isPending,
    error,
  } = useQuery({ queryKey: ['settings'], queryFn: () => api('/settings') });
  return (
    <>
      <Heading
        title="Configurações do sistema"
        description="Políticas operacionais e domínios corporativos autorizados."
      />
      <ErrorMessage error={error} />
      <section className="panel settings-panel">
        {isPending ? (
          <Skeleton />
        ) : (
          s && (
            <BasicForm
              fields={[
                {
                  key: 'domains',
                  label: 'Domínios autorizados, separados por vírgula',
                  required: true,
                  full: true,
                },
                {
                  key: 'settleDamaged',
                  label: 'Paletes danificados conferidos também baixam a obrigação',
                  type: 'checkbox',
                },
                {
                  key: 'blockOverdueDrivers',
                  label: 'Bloquear novas saídas para motoristas com pendências vencidas',
                  type: 'checkbox',
                },
              ]}
              defaults={{ domains: s.domains.join(', '), ...s.policy }}
              onSubmit={async (d) => {
                await save('/settings', {
                  domains: d.domains
                    .split(',')
                    .map((v: string) => v.trim())
                    .filter(Boolean),
                  policy: {
                    settleDamaged: d.settleDamaged,
                    blockOverdueDrivers: d.blockOverdueDrivers,
                  },
                });
                await refresh();
                toast('Configurações salvas.');
              }}
              submit="Salvar configurações"
              warning="As políticas são globais e exigem superadministrador para alteração."
            />
          )
        )}
      </section>
      <div className="notice">
        <ShieldCheck size={19} />
        <span>
          O procedimento de backup, criptografia e teste de restauração está documentado em
          docs/BACKUP.md. Segredos, conexão SMTP e armazenamento privado são configurados no
          servidor.
        </span>
      </div>
    </>
  );
}
export function NotificationsPage() {
  const { refresh } = usePortal();
  const { toast } = useFeedback();
  const { data, isPending, error } = useQuery({
    queryKey: ['notifications-page'],
    queryFn: () => api('/list/notifications?limit=100'),
  });
  const rows = data?.rows || [];
  return (
    <>
      <Heading
        title="Central de notificações"
        description="Alertas operacionais, confirmações e solicitações da sua filial."
      />
      <ErrorMessage error={error} />
      <section className="panel notifications-list">
        {isPending ? (
          <Skeleton />
        ) : (
          rows.map((n: any) => (
            <article key={n.id} className={n.read ? 'read' : ''}>
              <div className="notification-icon">
                <Bell size={20} />
              </div>
              <div>
                <strong>
                  {n.title}
                  {!n.read && <i className="unread-dot" />}
                </strong>
                <p>{n.message}</p>
                <small>
                  {new Date(n.createdAt).toLocaleString('pt-BR', { timeZone: 'America/Bahia' })}
                </small>
                <Link
                  to={n.link}
                  onClick={() => save(`/notifications/${n.id}`, { read: true }).then(refresh)}
                >
                  Abrir registro <ArrowRight size={13} />
                </Link>
              </div>
              <div className="row-actions">
                <button
                  className="icon-button"
                  title={n.read ? 'Marcar como não lida' : 'Marcar como lida'}
                  onClick={async () => {
                    try {
                      await save(`/notifications/${n.id}`, { read: !n.read });
                      await refresh();
                    } catch (e: any) {
                      toast(e.message, true);
                    }
                  }}
                >
                  <Check size={17} />
                </button>
                <button
                  className="icon-button"
                  title="Arquivar"
                  onClick={async () => {
                    await save(`/notifications/${n.id}`, { archived: true });
                    await refresh();
                  }}
                >
                  <Archive size={17} />
                </button>
              </div>
            </article>
          ))
        )}
        {!isPending && !rows.length && (
          <Empty
            title="Nenhuma notificação no momento"
            description="Os alertas da operação aparecerão aqui automaticamente."
          />
        )}
      </section>
    </>
  );
}
export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q = (params.get('q') || '').trim();
  const { data, isPending, error } = useQuery({
    queryKey: ['global-search', q],
    queryFn: () => api(`/search?${query({ q })}`),
    enabled: q.length >= 2,
  });
  return (
    <>
      <Heading
        title="Busca no portal"
        description={q.length>=2 ? `Resultados para “${q}” nas áreas autorizadas.` : 'Consulte movimentações e cadastros da sua filial.'}
      />
      <form className="panel register-search-form" role="search" onSubmit={event=>{
        event.preventDefault();
        const term=String(new FormData(event.currentTarget).get('q')||'').trim();
        setParams(term?{q:term}:{});
      }}>
        <Field label="Termo de busca" hint="Digite pelo menos dois caracteres."><input key={q} name="q" type="search" defaultValue={q} minLength={2} maxLength={120} required/></Field>
        <Button type="submit"><Search size={16}/>Buscar</Button>
      </form>
      <ErrorMessage error={error} />
      {q.length<2 || error ? null : isPending ? (
        <Skeleton />
      ) : !data?.some((group:any)=>group.rows.length) ? (
        <Empty title="Nenhum resultado encontrado" description="Revise o termo e tente novamente."/>
      ) : (
        data?.filter((group:any)=>group.rows.length).map((group: any) => (
          <section className="panel search-group" key={group.type}>
            <h3>{modules[group.type]?.title}</h3>
            {group.rows.map((r: any) => (
              <Link
                key={r.id}
                to={`/${group.type}?q=${encodeURIComponent(r.rps || r.code || r.name || r.plate)}`}
              >
                <span>
                  <strong>{r.code || r.name || r.plate}</strong>
                  <small>{r.rps || r.email || r.registration || r.carrier}</small>
                </span>
                <ChevronRight size={17} />
              </Link>
            ))}
          </section>
        ))
      )}
    </>
  );
}
