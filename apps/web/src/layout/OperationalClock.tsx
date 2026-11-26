import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock3 } from 'lucide-react';
import { api } from '../api';

const timeZone = 'America/Bahia';
const formatDate = new Intl.DateTimeFormat('pt-BR', { timeZone, dateStyle: 'short' });
const formatTime = new Intl.DateTimeFormat('pt-BR', { timeZone, timeStyle: 'medium', hourCycle: 'h23' });
const refreshMs = 60_000;
const retryMs = 15_000;
const maxAgeMs = 5 * refreshMs;
type NetworkTime = { utcMs: number; ageMs: number; source: string; receivedAt: number };

export function OperationalClock({ online }: { online: boolean }) {
  const { data, isError } = useQuery<NetworkTime>({
    queryKey: ['network-time'],
    queryFn: async ({ signal }) => {
      const time = await api('/system/time', { signal, cache: 'no-store' });
      return { ...time, receivedAt: performance.now() };
    },
    retry: false,
    refetchInterval: (query) => query.state.status === 'error' || (query.state.data?.ageMs ?? 0) >= refreshMs ? retryMs : refreshMs,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
  });
  const [tick, setTick] = useState(() => performance.now());
  useEffect(() => {
    const timer = window.setInterval(() => setTick(performance.now()), 250);
    return () => window.clearInterval(timer);
  }, []);

  const elapsed = data ? Math.max(0, tick - data.receivedAt) : 0;
  const age = data ? data.ageMs + elapsed : Infinity;
  const now = data && age < maxAgeMs ? new Date(data.utcMs + elapsed) : null;
  const stale = !online || isError || (data && (data.ageMs >= refreshMs || age >= refreshMs + retryMs));
  const status = stale ? (now ? 'Sem sincronia' : 'Horário indisponível') : now ? 'Horário de Salvador' : 'Sincronizando';

  return (
    <div className={`shell-clock${stale ? ' stale' : ''}`} aria-label="Relógio de Salvador"
      title={now && !stale ? `Horário de Salvador sincronizado via ${data?.source}` : status}>
      <Clock3 size={17} aria-hidden="true" />
      {now ? <time dateTime={now.toISOString()}>{formatTime.format(now)}</time> : <span className="shell-clock-placeholder">--:--:--</span>}
      <div className="shell-clock-caption">
        <small>{status}</small>
        {now && <span>{formatDate.format(now)}</span>}
      </div>
    </div>
  );
}
