import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { DashboardFilters, DashboardExtra } from './dashboard-extra';
import { useQuery } from '@tanstack/react-query';
import {
  Package,
  Truck,
  Building2,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowRight,
  Plus,
  CalendarDays,
  ChevronRight,
  Warehouse,
  AlertTriangle,
  TrendingUp,
  RotateCcw,
  Check,
  FileText,
  HandCoins,
  ClipboardCheck,
  Clock3,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  BarChart,
  Bar,
  Legend,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { api, query, number, date, can, iso, today } from './api';
import { Badge, Button, Select, Skeleton, Empty } from './ui';
import { usePortal } from './App';
export function Dashboard() {
  const { user, open } = usePortal();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = Object.fromEntries(searchParams.entries());
  const days = Number(filters.preset || 30);
  const setDays = (value: number) => {
    const next: Record<string, string> = { ...filters, preset: String(value) };
    delete next.from;
    delete next.to;
    setSearchParams(next, { replace: true });
  };
  const from = new Date();
  const end = new Date();
  if (days === -1) {
    from.setDate(from.getDate() - 1);
    end.setDate(end.getDate() - 1);
  } else if (days === -2) from.setDate(1);
  else if (days === -3) {
    from.setMonth(from.getMonth() - 1, 1);
    end.setDate(0);
  } else from.setDate(from.getDate() - Math.max(1, days) + 1);
  const local = (value: Date) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia' }).format(value);
  const params = {
    ...filters,
    from: iso(filters.from || local(from)),
    to: iso(filters.to || local(end), true),
  };
  const {
    data: d,
    isPending,
    error,
  } = useQuery({
    queryKey: ['dashboard', params],
    queryFn: () => api(`/dashboard?${query(params)}`),
    refetchInterval: 60000,
  });
  const k = d?.indicators || {};
  const filteredLink = (link: string) => {
    const [pathname, search = ''] = link.split('?');
    const p = new URLSearchParams(search);
    for (const key of ['driverId', 'vehicleId', 'palletTypeId', 'carrier'])
      if (filters[key]) p.set(key, filters[key]);
    if (pathname === '/balances') p.set('asOf', filters.to || local(end));
    return pathname + (p.size ? '?' + p.toString() : '');
  };
  const cards = [
    {
      title: 'Paletes disponíveis',
      value: k.available,
      icon: Package,
      color: 'red',
      link: '/stock',
      foot: 'Estoque físico na filial',
      detail: 'Disponíveis para operação',
    },
    {
      title: 'Com motoristas',
      value: k.withDrivers,
      icon: Truck,
      color: 'blue',
      link: '/pending',
      foot: `${number(k.drivers)} motoristas com pendência`,
      detail: 'Responsabilidade de devolução',
    },
    {
      title: 'A receber de filiais',
      value: k.receivable,
      icon: Building2,
      color: 'orange',
      link: '/balances',
      foot: `${number(k.rps)} RPS em aberto`,
      detail: 'Obrigações confirmadas',
    },
    {
      title: 'Paletes em atraso',
      value: k.overdue,
      icon: Clock3,
      color: 'amber',
      link: '/pending?overdue=true',
      foot: 'Acompanhar pendências',
      detail: 'Prazo de devolução vencido',
    },
  ];
  const quick = [
    { label: 'Nova saída', icon: ArrowUpRight, type: 'dispatch', module: 'dispatches' },
    { label: 'Registrar retorno', icon: ArrowDownLeft, type: 'return', module: 'returns' },
    { label: 'Nova transferência', icon: Truck, type: 'transfer', module: 'transfers' },
    {
      label: 'Receber transferência',
      icon: ClipboardCheck,
      link: '/transfers?status=IN_TRANSIT',
      module: 'transfers',
    },
    { label: 'Consultar pendências', icon: ClipboardCheck, link: '/pending', module: 'dispatches' },
    { label: 'Gerar cobrança', icon: HandCoins, type: 'collection', module: 'collections' },
  ];
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Visão geral de paletes</h1>
        </div>
        <div className="heading-actions">
          <span className="branch-label">
            <MapMarker />
            Filial {user.branch.code}
          </span>
          {can(user, 'dispatches', 'create') && (
            <Button onClick={() => open('dispatch')}>
              <Plus size={17} />
              Nova saída
            </Button>
          )}
        </div>
      </div>

      <div className="section-top">
        <div>
          <h2>Indicadores da operação</h2>
          <p>Saldos acumulados até {date(params.to)} · movimentos no período selecionado</p>
        </div>
        <span className="live">
          <i />
          Atualizado automaticamente
        </span>
      </div>
      <DashboardFilters
        value={filters}
        onChange={(value) => setSearchParams(value, { replace: true })}
      />
      {error ? <div className="inline-error">{(error as Error).message}</div> : null}
      {isPending ? (
        <Skeleton />
      ) : (
        <div className="metric-grid">
          {cards.map((c) => (
            <button
              className="metric-card"
              key={c.title}
              onClick={() => navigate(filteredLink(c.link))}
              title={c.detail}
            >
              <div className="metric-top">
                <span>{c.title}</span>
                <div className={`metric-icon ${c.color}`}>
                  <c.icon size={20} />
                </div>
              </div>
              <div className="metric-value">
                {number(c.value)}
                <small>paletes</small>
              </div>
              <div className="metric-foot">
                <span>{c.foot}</span>
                <ArrowUpRight size={15} />
              </div>
            </button>
          ))}
        </div>
      )}
      <section className="quick-panel">
        <div className="quick-title">
          <span className="section-kicker">MENOS CLIQUES, MAIS AGILIDADE</span>
          <h3>Acessos rápidos</h3>
        </div>
        <div className="quick-actions">
          {quick
            .filter((q) => can(user, q.module, q.type ? 'create' : 'view'))
            .map((q) => (
              <button key={q.label} onClick={() => (q.type ? open(q.type) : navigate(q.link!))}>
                <div>
                  <q.icon size={19} />
                </div>
                <span>{q.label}</span>
                <ChevronRight size={14} />
              </button>
            ))}
        </div>
      </section>
      <div className="section-top chart-section-title">
        <div>
          <h2>Movimentação de paletes</h2>
          <p>Fluxos no período selecionado · filial {user.branch.code}</p>
        </div>
        <div className="period-selector">
          <CalendarDays size={15} />
          <Select
            aria-label="Período dos gráficos"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            <option value={1}>Hoje</option>
            <option value={-1}>Ontem</option>
            <option value={7}>Últimos 7 dias</option>
            <option value={15}>Últimos 15 dias</option>
            <option value={30}>Últimos 30 dias</option>
            <option value={-2}>Mês atual</option>
            <option value={-3}>Mês anterior</option>
            <option value={90}>Últimos 90 dias</option>
          </Select>
        </div>
      </div>
      <div className="chart-grid">
        <section className="panel flow-chart">
          <div className="panel-heading">
            <div>
              <h3>Saídas e retornos</h3>
              <p>Compare o que saiu com o que voltou</p>
            </div>
            <span className="chart-total">
              {number(k.periodOut)}
              <small>saídas no período</small>
            </span>
          </div>
          <div className="chart-content">
            <ResponsiveContainer width="100%" height={230}>
              <AreaChart
                data={d?.daily || []}
                margin={{ top: 15, right: 10, bottom: 0, left: -20 }}
              >
                <defs>
                  <linearGradient id="outfill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#E60035" stopOpacity={0.17} />
                    <stop offset="100%" stopColor="#E60035" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 5" vertical={false} stroke="var(--border)" />
                <XAxis
                  dataKey="date"
                  tickFormatter={(v) => String(v).slice(5).split('-').reverse().join('/')}
                  tickLine={false}
                  axisLine={false}
                  minTickGap={35}
                  tick={{ fontSize: 10, fill: '#8b93a5' }}
                />
                <YAxis
                  allowDecimals={false}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 10, fill: '#8b93a5' }}
                />
                <Tooltip
                  labelFormatter={(v) => date(String(v))}
                  contentStyle={{ borderRadius: 10, border: '1px solid #e6e8ee', fontSize: 12 }}
                />
                <Area
                  type="monotone"
                  name="Saídas"
                  dataKey="out"
                  stroke="#E60035"
                  strokeWidth={2.5}
                  fill="url(#outfill)"
                />
                <Area
                  type="monotone"
                  name="Retornos"
                  dataKey="returned"
                  stroke="#28a583"
                  strokeWidth={2.5}
                  fill="transparent"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="chart-legend">
            <span>
              <i className="red-dot" />
              Saídas <b>{number(k.periodOut)}</b>
            </span>
            <span>
              <i className="green-dot" />
              Retornos <b>{number(k.periodReturned)}</b>
            </span>
            <Link to="/history">
              Ver movimentações <ArrowRight size={14} />
            </Link>
          </div>
        </section>
        <section className="panel branch-chart">
          <div className="panel-heading">
            <div>
              <h3>Saldo a receber por filial</h3>
              <p>Obrigações confirmadas e em aberto</p>
            </div>
            <Building2 size={18} />
          </div>
          {d?.branches?.length ? (
            <div className="branch-ranking">
              {d.branches.map((b: any, i: number) => (
                <Link key={b.id} to={`/balances?branch=${b.id}`}>
                  <div>
                    <span className="rank-number">0{i + 1}</span>
                    <strong>
                      {b.code} <small>{b.name}</small>
                    </strong>
                    <b>{number(b.receivable)}</b>
                  </div>
                  <div className="rank-track">
                    <i style={{ width: `${(b.receivable / d.branches[0].receivable) * 100}%` }} />
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <Empty
              title="Tudo em dia por aqui"
              description="Os saldos confirmados das filiais aparecerão neste painel."
            />
          )}
          <Link className="panel-bottom-link" to="/balances">
            Consultar saldo por filial <ArrowRight size={15} />
          </Link>
        </section>
      </div>
      <section className="panel pending-panel">
        <div className="panel-heading">
          <div>
            <h3>Pendências que merecem atenção</h3>
            <p>Prioridade para os prazos de devolução mais próximos</p>
          </div>
          <Link className="text-link" to="/pending">
            Ver todas <ArrowRight size={15} />
          </Link>
        </div>
        {d?.recent?.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>DOCUMENTO</th>
                  <th>RESPONSÁVEL</th>
                  <th>TIPO DE PALETE</th>
                  <th>PENDENTES</th>
                  <th>PRAZO</th>
                  <th>SITUAÇÃO</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {d.recent.map((r: any) => (
                  <tr key={r.id}>
                    <td className="strong">{r.document}</td>
                    <td>
                      <span className="table-avatar">{r.counterparty?.[0] || 'P'}</span>
                      {r.counterparty}
                    </td>
                    <td>{r.palletType.name}</td>
                    <td className="strong">{number(r.pending)}</td>
                    <td>{date(r.dueDate)}</td>
                    <td>
                      <Badge status={r.status} overdue={r.overdue} />
                    </td>
                    <td>
                      <button
                        className="icon-button"
                        title="Registrar devolução"
                        onClick={() =>
                          open('return', {
                            kind: r.kind,
                            counterpartyId: r.partyId || r.counterpartyId,
                          })
                        }
                      >
                        <ArrowUpRight size={17} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="Sua operação começa com o primeiro registro"
            description="Cadastre os tipos de paletes, confira o estoque inicial e registre as movimentações."
            action={
              <Link className="text-link" to="/stock">
                Preparar estoque <ArrowRight size={14} />
              </Link>
            }
          />
        )}
      </section>
      <div className="bottom-metrics">
        {[
          {
            label: 'Em trânsito',
            value: k.inTransit,
            link: '/transfers?status=IN_TRANSIT',
            icon: Truck,
          },
          { label: 'Em quarentena', value: k.quarantine, link: '/stock', icon: AlertTriangle },
          { label: 'SSA deve a filiais', value: k.payable, link: '/balances', icon: Building2 },
          {
            label: 'Paleteiras disponíveis',
            value: k.jacksAvailable,
            link: '/jacks',
            icon: Warehouse,
          },
        ].map((c) => (
          <Link key={c.label} to={filteredLink(c.link)}>
            <c.icon size={19} />
            <div>
              <span>{c.label}</span>
              <strong>{number(c.value)}</strong>
            </div>
            <ChevronRight size={16} />
          </Link>
        ))}
      </div>
      <DashboardExtra data={d} />
    </>
  );
}
function MapMarker() {
  return <Warehouse size={14} />;
}
