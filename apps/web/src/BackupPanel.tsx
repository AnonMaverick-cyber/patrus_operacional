import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Play } from 'lucide-react';
import { usePortal } from './App';
import { api, save } from './api';
import { Button, Badge, Empty, Skeleton, useFeedback } from './ui';
import { BasicForm } from './forms';

type BackupJob = {
  id: string;
  kind: 'BACKUP' | 'RESTORE_TEST';
  status: 'RUNNING' | 'SUCCESS' | 'FAILED';
  message: string;
  filename: string | null;
  startedAt: string;
  finishedAt: string | null;
  scheduledDay: string | null;
};
type BackupStatus = {
  settings: { enabled: boolean; time: string; retentionDays: number; directory: string };
  jobs: BackupJob[];
  lastBackup: BackupJob | null;
  lastVerification: BackupJob | null;
  backupAgeHours: number | null;
  connection: { https: boolean; secureCookie: boolean };
};
const backupTime = (value?: string | null) =>
  value ? new Date(value).toLocaleString('pt-BR', { timeZone: 'America/Bahia' }) : '—';

export function BackupPanel() {
  const { user, refresh } = usePortal(),
    { toast } = useFeedback();
  const { data, isPending, error } = useQuery<BackupStatus>({
    queryKey: ['backup-status'],
    queryFn: () => api('/system/backup'),
    enabled: user.role === 'SUPERADMIN',
    refetchInterval: 5000,
  });
  const [busy, setBusy] = useState(false);
  if (user.role !== 'SUPERADMIN')
    return <div className="notice">Backups completos são gerenciados pelo superadministrador.</div>;
  if (isPending) return <Skeleton />;
  if (error) return <div className="inline-error">{error.message}</div>;
  if (!data) return <Skeleton />;
  const running = data.jobs.some((j) => j.status === 'RUNNING');
  const run = async (kind: 'run' | 'verify', filename?: string | null) => {
    setBusy(true);
    try {
      await save(`/system/backup/${kind}`, filename ? { filename } : {});
      await refresh();
      toast('Operação iniciada. Acompanhe o resultado abaixo.');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Falha ao iniciar a operação.', true);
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
        <dl className="ssa-facts">
          <div>
            <dt>Conexão atual</dt>
            <dd>
              {data.connection.https ? 'HTTPS' : 'HTTP'} · Cookie{' '}
              {data.connection.secureCookie ? 'com Secure' : 'sem Secure'}
            </dd>
          </div>
          <div>
            <dt>Última tentativa</dt>
            <dd>{backupTime(data.jobs[0]?.startedAt)}</dd>
          </div>
          <div>
            <dt>Último backup concluído</dt>
            <dd>
              {backupTime(data.lastBackup?.finishedAt)}
              {data.backupAgeHours !== null && ' · ' + data.backupAgeHours + ' h'}
            </dd>
          </div>
          <div>
            <dt>Última restauração verificada</dt>
            <dd>{backupTime(data.lastVerification?.finishedAt)}</dd>
          </div>
        </dl>
        {data.jobs[0]?.status === 'FAILED' && (
          <p role="alert" className="inline-error">
            {data.jobs[0].message}
          </p>
        )}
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
        <div className="table-scroll" tabIndex={0} role="region" aria-label="Histórico de backup e restauração">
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
              {data.jobs.map((j) => (
                <tr key={j.id}>
                  <td>{backupTime(j.startedAt)}</td>
                  <td>
                    {j.kind === 'RESTORE_TEST'
                      ? 'Teste de restauração'
                      : j.scheduledDay
                        ? 'Backup agendado'
                        : 'Backup manual'}
                  </td>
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
      <section className="panel settings-panel">
        <h3>Reset do banco de dados</h3>
        <p>Apaga permanentemente os dados operacionais de todas as filiais, incluindo importações Benner, rastreamento Apisul, saldos e movimentações. Usuários, filiais, configurações, auditoria e backups são preservados.</p>
        <Button type="button" busy={busy} onClick={async () => {
          const confirmation = window.prompt('Para limpar todas as filiais, digite LIMPAR TODAS AS BASES');
          if (confirmation === null) return;
          if (confirmation !== 'LIMPAR TODAS AS BASES') {
            toast('Texto de confirmação incorreto. Operação cancelada.', true);
            return;
          }
          setBusy(true);
          try {
            await save('/system/reset', { confirmation });
            await refresh();
            toast('Bases operacionais de todas as filiais limpas.');
          } catch (error) {
            toast(error instanceof Error ? error.message : 'Falha ao limpar as bases.', true);
          } finally {
            setBusy(false);
          }
        }}>Limpar todas as bases operacionais</Button>
      </section>
    </>
  );
}
