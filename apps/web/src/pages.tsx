import { useDeferredValue } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import {
Plus,
Search,ChevronRight,RotateCcw,
Eye,
Edit3,ArrowRight,AlertCircle,Clock3,ShieldCheck
} from 'lucide-react';
import { api, query, can, iso, roleNames } from './api';
import { Badge, Button, dataColumn as column, DataTable, Empty, Field, Skeleton } from './ui';
import { usePortal } from './App';
import './approval.css';
import {statusLabel} from './ssa/labels';
import {positivePage} from './ssa/route-values';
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
  branches: {
    title: 'Cadastro de filiais',
    description: 'Unidades corporativas autorizadas para as operações.',
    action: 'Cadastrar filial',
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
export function ModulePage({fixedType}:{fixedType?:string}={}) {
  const matched = useParams();
  const type = fixedType || matched.module || '';
  const config = modules[type];
  const { user, open } = usePortal();
  const [params, setParams] = useSearchParams();
  const search = useDeferredValue(params.get('q') || '');
  const page = positivePage(params.get('page'));
  const filters = {
    limit: user.preferences?.pageSize || 20,
    ...Object.fromEntries(params.entries()),
  };
  const { data, isPending, error } = useQuery({
    queryKey: ['list', type, { ...filters, q: search }],
    queryFn: () => api(`/list/${type}?${query({ ...filters, q: search })}`),
    enabled: !!config && can(user, config.module || type),
  });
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
  };
  const rows = data?.rows || [];
  const filterKeys = ['q', 'from', 'to', 'status', 'direction'];
  const pendingOnly = type === 'users' && params.get('approval') === 'pending';
  const filtered = filterKeys.some(key => params.has(key));
  const clearFilters = () => {
    const next = new URLSearchParams(params);
    for (const key of [...filterKeys, 'page']) next.delete(key);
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
      {type === 'branches' && can(user,'branches','edit') && iconButton(<Edit3 size={16}/>, 'Editar cadastro',()=>open(type,r))}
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
  if (type === 'branches')
    columns = [
      column('code', 'CÓDIGO', (r) => <strong>{r.code}</strong>),
      column('name', 'FILIAL'),
      column('city', 'CIDADE'),
      column('state', 'UF'),
      column('contact', 'RESPONSÁVEL'),
      column('email', 'E-MAIL'),
      column('active', 'SITUAÇÃO', (r) => <Badge status={r.active ? 'AVAILABLE' : 'RETIRED'} />),
    ];
  if (type === 'audit')
    columns = [
      column('createdAt', 'DATA / HORA', (r) =>
        new Date(r.createdAt).toLocaleString('pt-BR', { timeZone: 'America/Bahia' }),
      ),
      column('action', 'AÇÃO',r=>statusLabel(r.action)),
      column('module', 'MÓDULO',r=>statusLabel(r.module)),
      column('userId', 'USUÁRIO', (r) => <span title={r.userId}>{r.userName||'Sistema'}</span>),
      column('recordId', 'REGISTRO', (r) => <span title={r.recordId}>{r.recordId?.slice(0, 20) || '—'}</span>),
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
  columns.push(column('actions', 'AÇÕES', actions));
  return (
    <>
      <Heading
        title={config.title}
        description={config.description}
        action={
          config.action &&
          can(user, m, type === 'users' ? 'users' : 'create') &&
          (type !== 'branches' ||
            ['ADMIN', 'SUPERADMIN'].includes(user.role)) ? (
            <Button onClick={() => open(config.form || type)}>
              <Plus size={17} />
              {config.action}
            </Button>
          ) : null
        }
      />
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
                type === 'users' ? 'Buscar nome, matrícula ou e-mail' : type === 'branches'
                  ? 'Buscar código, filial ou cidade'
                  : 'Buscar ação, módulo ou registro'
              }
              value={params.get('q') || ''}
              onChange={(e) => setFilter('q', e.target.value)}
            />
          </div>
          <div className="table-tools">
            {type==='audit' && (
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
            setParams(p);
          }}
        />
      </section>
    </>
  );
}
export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q = (params.get('q') || '').trim();
  const { data, isPending, error } = useQuery({
    queryKey: ['global-search', q],
    queryFn: () => api(`/global-search?${query({ q })}`),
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
      ) : !data?.items?.length ? (
        <Empty title="Nenhum resultado encontrado" description="Revise o termo e tente novamente."/>
      ) : (
        <section className="panel search-group">{data.items.map((item:any)=><Link key={item.path} to={item.path}>
          <span><strong>{item.title}</strong><small>{item.subtitle}</small></span><ChevronRight size={17}/>
        </Link>)}</section>
      )}
    </>
  );
}
