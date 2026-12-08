import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { usePortal, PasswordForm } from './App';
import { api, save, roleNames } from './api';
import { useFeedback } from './ui';
import { BasicForm } from './forms';
export function AccountPanel() {
  const { user, refresh } = usePortal();
  const { toast } = useFeedback();
  const { data: p } = useQuery({
    queryKey: ['preferences'],
    queryFn: () => api('/account/preferences'),
  });
  const [mfa, setMfa] = useState<any>(null);
  return (
    <>
      <div className="notice">
        <ShieldCheck size={20} />
        <span>
          <strong>{user.name}</strong>
          <br />
          {user.email} · {roleNames[user.role]}
          <br />
          Filial {user.branch.code}
        </span>
      </div>
      <details>
        <summary>Alterar minha senha</summary>
        <PasswordForm />
      </details>
      {p && (
        <details open>
          <summary>Preferências e notificações</summary>
          <BasicForm
            fields={[
              {
                key: 'theme',
                label: 'Tema',
                options: [
                  { value: 'light', label: 'Claro' },
                  { value: 'dark', label: 'Escuro' },
                  { value: 'system', label: 'Seguir o sistema' },
                ],
              },
              {
                key: 'pageSize',
                label: 'Registros por página',
                options: [20, 50, 100].map((n) => ({ value: String(n), label: String(n) })),
              },
              { key: 'enabled', label: 'Receber notificações operacionais', type: 'checkbox' },
              {
                key: 'intervalMinutes',
                label: 'Intervalo de alertas (minutos)',
                type: 'number',
                min: 1,
                max: 1440,
              },
            ]}
            defaults={{ theme: p.theme, pageSize: String(p.pageSize), ...p.notifications }}
            onSubmit={async (d) => {
              await save('/account/preferences', {
                theme: d.theme,
                pageSize: Number(d.pageSize),
                notifications: {
                  enabled: d.enabled,
                  intervalMinutes: d.intervalMinutes,
                  kinds: d.kinds || p.notifications.kinds,
                },
              });
              await refresh();
              toast('Preferências salvas.');
            }}
            submit="Salvar preferências"
          />
          <div className="notification-kinds">
            {[
              'access',
            ].map((kind) => (
              <label className="checkbox-label" key={kind}>
                <input
                  type="checkbox"
                  checked={p.notifications.kinds.includes(kind)}
                  onChange={async (e) => {
                    const kinds = e.target.checked
                      ? [...p.notifications.kinds, kind]
                      : p.notifications.kinds.filter((k: string) => k !== kind);
                    await save('/account/preferences', {
                      ...p,
                      notifications: { ...p.notifications, kinds },
                    });
                    await refresh();
                  }}
                />
                {
                  (
                    {
                      access: 'Acesso',
                    } as any
                  )[kind]
                }
              </label>
            ))}
          </div>
        </details>
      )}
      <details open>
        <summary>Autenticação em duas etapas</summary>
        <p className="muted">
          Use um aplicativo autenticador corporativo. Os códigos não são enviados a um serviço
          externo pelo portal.
        </p>
        {!user.mfaEnabled && !mfa && (
          <BasicForm
            fields={[
              {
                key: 'password',
                label: 'Senha atual para ativar o autenticador',
                type: 'password',
                required: true,
              },
            ]}
            onSubmit={async (d) => setMfa(await save('/account/mfa/setup', d))}
            submit="Configurar autenticador"
          />
        )}
        {mfa && (
          <>
            <div className="qr-card">
              <img src={mfa.qr} alt="QR Code para configurar seu autenticador" />
              <code>{mfa.secret}</code>
              <p>
                Registre esta chave no autenticador antes de confirmar. Ela não será exibida
                novamente após a ativação.
              </p>
            </div>
            <BasicForm
              fields={[{ key: 'code', label: 'Código de seis dígitos', required: true }]}
              onSubmit={async (d) => {
                await save('/account/mfa/confirm', d);
                setMfa(null);
                await refresh();
                toast('Autenticação em duas etapas ativada.');
              }}
              submit="Confirmar ativação"
            />
          </>
        )}
        {user.mfaEnabled && (
          <BasicForm
            fields={[
              { key: 'password', label: 'Senha atual', type: 'password', required: true },
              { key: 'code', label: 'Código do autenticador', required: true },
            ]}
            onSubmit={async (d) => {
              await save('/account/mfa/disable', d);
              await refresh();
              toast('Autenticador desativado.');
            }}
            warning="A desativação exige a senha atual e um código válido."
            submit="Desativar autenticador"
          />
        )}
      </details>
    </>
  );
}
