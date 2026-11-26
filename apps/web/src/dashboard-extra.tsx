import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import { Field, Select, Button } from './ui';
import { Lookup } from './Lookup';
import { number, date, today, iso, query } from './api';
const colors = ['#31a386', '#ffb640', '#ff8500', '#ec5670', '#d30b3c', '#8a203e'];
export function DashboardFilters({
  value,
  onChange,
}: {
  value: Record<string, string>;
  onChange: (value: Record<string, string>) => void;
}) {
  const set = (key: string, v: string) => onChange({ ...value, [key]: v });
  return (
    <details className="panel dashboard-filters">
      <summary>Filtros da operação e período personalizado</summary>
      <div className="form-grid">
        <Field label="Data inicial">
          <input
            type="date"
            value={value.from || ''}
            onChange={(e) => set('from', e.target.value)}
          />
        </Field>
        <Field label="Data final">
          <input
            type="date"
            min={value.from}
            max={today()}
            value={value.to || ''}
            onChange={(e) => set('to', e.target.value)}
          />
        </Field>
        <Field label="Motorista">
          <Lookup
            label="Filtrar motorista do dashboard"
            type="drivers"
            value={value.driverId || ''}
            onChange={(v) => set('driverId', v)}
          />
        </Field>
        <Field label="Veículo">
          <Lookup
            label="Filtrar veículo do dashboard"
            type="vehicles"
            value={value.vehicleId || ''}
            onChange={(v) => set('vehicleId', v)}
          />
        </Field>
        <Field label="Tipo de palete">
          <Lookup
            label="Filtrar tipo do dashboard"
            type="pallet-types"
            value={value.palletTypeId || ''}
            onChange={(v) => set('palletTypeId', v)}
          />
        </Field>
        <Field label="Transportadora">
          <input value={value.carrier || ''} onChange={(e) => set('carrier', e.target.value)} />
        </Field>
      </div>
      <Button variant="secondary" onClick={() => onChange({})}>
        Limpar filtros
      </Button>
      <p className="muted">
        O estoque representa a posição física da filial e do tipo selecionado. Motorista e veículo
        filtram movimentações e responsabilidades; não repartem o estoque disponível.
      </p>
    </details>
  );
}
export function DashboardExtra({ data }: { data: any }) {
  const k = data?.indicators || {};
  const todayFilter = query({ from: iso(today()), to: iso(today(), true), received: 'true' });
  return (
    <>
      <div className="bottom-metrics extra-metrics">
        {[
          [
            'Devoluções conferidas no dia',
            k.returnsToday,
            `/returns?status=RECEIVED&${todayFilter}`,
          ],
          [
            'Recebidos de filiais no período',
            k.receivedFromBranches,
            '/transfers?direction=received',
          ],
          ['Veículos com pendências', k.vehicles, '/dispatches?open=true'],
          ['RPS em aberto', k.rps, '/transfers?open=true'],
          ['Retornos em trânsito', k.returnsInTransit, '/returns?status=IN_TRANSIT'],
          ['Paleteiras indisponíveis', k.jacksUnavailable, '/jacks?unavailable=true'],
          ['Paletes reservados', k.reserved, '/stock'],
          ['Paletes em investigação', k.investigation, '/discrepancies'],
        ].map(([title, value, link]) => (
          <Link key={String(title)} to={String(link)}>
            <div>
              <span>{title}</span>
              <strong>{number(Number(value) || 0)}</strong>
            </div>
          </Link>
        ))}
      </div>
      <div className="chart-grid extra-charts">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h3>Movimentação por semana</h3>
              <p>Saídas, retornos e transferências no período</p>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={data?.weekly || []} margin={{ left: 0, right: 20, bottom: 10 }}>
              <CartesianGrid vertical={false} strokeDasharray="3 4" />
              <XAxis dataKey="date" tickFormatter={(v) => date(v)} tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
              <Tooltip />
              <Legend />
              <Bar dataKey="out" name="Saídas" fill="#e60035" />
              <Bar dataKey="returned" name="Retornos" fill="#31a386" />
              <Bar dataKey="transfers" name="Transferências" fill="#ff8500" />
            </BarChart>
          </ResponsiveContainer>
        </section>
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h3>Evolução mensal do estoque</h3>
              <p>Posição disponível ao final de cada mês</p>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={data?.monthly || []} margin={{ left: 0, right: 20, bottom: 10 }}>
              <XAxis dataKey="date" tick={{ fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
              <CartesianGrid vertical={false} strokeDasharray="3 4" />
              <Tooltip />
              <Area dataKey="stock" name="Estoque disponível" stroke="#e60035" fill="#ffe4eb" />
            </AreaChart>
          </ResponsiveContainer>
        </section>
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h3>Pendências por faixa de atraso</h3>
              <p>Faixas definidas pela administração</p>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={260}>
            <PieChart>
              <Pie
                data={(data?.aging || []).filter((a: any) => a.value > 0)}
                dataKey="value"
                nameKey="name"
                innerRadius={55}
                outerRadius={80}
              >
                {(data?.aging || []).map((_: any, i: number) => (
                  <Cell key={i} fill={colors[i % colors.length]} />
                ))}
              </Pie>
              <Tooltip />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </section>
        <section className="panel">
          <div className="panel-heading">
            <div>
              <h3>Motoristas com maior pendência</h3>
              <p>Saldo de responsabilidade, sem duplicação por placa</p>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart
              data={data?.drivers || []}
              layout="vertical"
              margin={{ left: 5, right: 25, bottom: 10 }}
            >
              <XAxis type="number" allowDecimals={false} tick={{ fontSize: 10 }} />
              <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 10 }} />
              <Tooltip />
              <Bar dataKey="pending" name="Pendentes" fill="#e60035" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </section>
      </div>
    </>
  );
}
