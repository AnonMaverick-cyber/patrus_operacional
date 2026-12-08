import { useQuery } from '@tanstack/react-query';
import { usePortal } from './App';
import { api, save } from './api';
import { Skeleton, useFeedback } from './ui';
import { Heading } from './pages';
import { BasicForm } from './forms';
import { BackupPanel } from './BackupPanel';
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
              ]}
              defaults={{
                domains: s.domains.join(', '),
                notificationIntervalMinutes: s.policy.notificationIntervalMinutes ?? 5,
                retentionDays: s.policy.retentionDays ?? 365,
              }}
              onSubmit={async (d) => {
                if (user.role !== 'SUPERADMIN')
                  throw new Error('Somente o superadministrador altera as políticas globais.');
                const { domains, ...policy } = d;
                await save('/settings', {
                  domains: domains
                    .split(',')
                    .map((s: string) => s.trim())
                    .filter(Boolean),
                  policy,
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
