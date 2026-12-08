import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { useQuery } from '@tanstack/react-query';
import {
Copy,ShieldCheck,AlertTriangle
} from 'lucide-react';
import { usePortal } from './App';
import { api, save, iso, date, can, roleNames } from './api';
import { Modal, Button, Field, Select, Empty, useFeedback } from './ui';
import { AccountPanel } from './advanced-forms';
export type FieldDef = {
  key: string;
  label: string;
  type?: string;
  required?: boolean;
  options?: { value: string; label: string }[];
  hint?: string;
  min?: number;
  max?: number;
  full?: boolean;
};
const entityFields: Record<string, FieldDef[]> = {
  branches: [
    { key: 'code', label: 'Código real da filial', required: true },
    { key: 'name', label: 'Nome', required: true },
    { key: 'city', label: 'Cidade', required: true },
    { key: 'state', label: 'UF', required: true },
    { key: 'contact', label: 'Responsável operacional' },
    { key: 'email', label: 'E-mail corporativo', type: 'email' },
    { key: 'phone', label: 'Telefone' },
    { key: 'address', label: 'Endereço', full: true },
    { key: 'active', label: 'Filial ativa', type: 'checkbox' },
  ],
};
export function BasicForm({
  fields,
  defaults = {},
  children,
  onSubmit,
  submit = 'Confirmar operação',
  warning,
}: {
  fields: FieldDef[];
  defaults?: any;
  children?: ReactNode;
  onSubmit: (data: any) => Promise<void>;
  submit?: string;
  warning?: string;
}) {
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const lock=useRef(false);
  const { register, handleSubmit, control, reset, formState:{isDirty} } = useForm({ defaultValues: defaults });
  useEffect(()=>{
    if(!isDirty||busy)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[isDirty,busy]);
  return (
    <form
      data-unsaved={isDirty||undefined}
      aria-busy={busy||undefined}
      onSubmit={handleSubmit(async (d) => {
        if(lock.current)return;
        lock.current=true;
        setBusy(true);
        try {
          const data: any = { ...d };
          fields.forEach((f) => {
            if (f.type === 'number')
              data[f.key] =
                data[f.key] === '' || data[f.key] === undefined ? undefined : Number(data[f.key]);
            if (f.type === 'date') data[f.key] = data[f.key] ? iso(data[f.key], true) : undefined;
          });
          await onSubmit(data);
          reset(d);
        } catch (e: any) {
          toast(e.message, true);
        } finally {
          lock.current=false;
          setBusy(false);
        }
      })}
    >
      <div className="form-grid">
        {fields.map((f) => (
          <Field className={f.full ? 'span-2' : ''} key={f.key} label={f.label} hint={f.hint}>
            {f.options ? (
              <Controller
                name={f.key}
                control={control}
                defaultValue={defaults[f.key] ?? (f.required ? '' : f.options[0]?.value || '')}
                render={({ field }) => (
                  <Select
                    {...field}
                    aria-label={f.label}
                    value={field.value ?? ''}
                    required={f.required}
                  >
                    {f.required && <option value="">Selecione...</option>}
                    {f.options?.map((o) => (
                      <option value={o.value} key={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                )}
              />
            ) : f.type === 'textarea' ? (
              <textarea {...register(f.key)} rows={3} required={f.required} maxLength={1000} />
            ) : (
              <input
                {...register(f.key)}
                type={f.type || 'text'}
                required={f.required}
                min={f.min}
                max={f.max}
                maxLength={f.type === 'email' ? 200 : 1000}
                step={f.type === 'number' ? 1 : undefined}
              />
            )}
          </Field>
        ))}
      </div>
      {children}
      {warning && (
        <div className="notice amber">
          <AlertTriangle size={17} />
          <span>{warning}</span>
        </div>
      )}
      <div className="form-footer">
        <span className="muted">
          <ShieldCheck size={14} />
          Operação registrada e auditada
        </span>
        <Button busy={busy} type="submit">
          {submit}
        </Button>
      </div>
    </form>
  );
}
function useCatalogs() {
  const { user } = usePortal();
  return useQuery({
    queryKey: ['form-catalogs'],
    queryFn: async () => {
      const pairs = await Promise.all(
        ['branches']
          .filter((t) => can(user, t))
          .map(async (t) => [t, (await api(`/list/${t}?limit=100`)).rows]),
      );
      return Object.fromEntries(pairs);
    },
  });
}
function UserForm({ record, done }: { record?: any; done: (r: any) => void }) {
  const { user } = usePortal();
  const { data: catalog } = useCatalogs();
  const [permissions, setPermissions] = useState<Record<string, boolean>>(
    record?.permissions || {},
  );
  const [matrix, setMatrix] = useState(false);
  const [branchIds, setBranchIds] = useState<string[]>(
    (record?.allowedBranches || []).map((b: any) => b.id),
  );
  const modules = [
    'operational',
    'apisul',
    'notifications',
    'branches',
    'users',
    'settings',
    'audit',
  ];
  const actions = [
    'view',
    'create',
    'edit',
    'approve',
    'cancel',
    'reverse',
    'export',
    'adjust',
    'import',
    'users',
    'arrive',
    'unload',
    'schedule',
    'treat',
  ];
  return (
    <BasicForm
      fields={[
        { key: 'name', label: 'Nome completo', required: true },
        {
          key: 'email',
          label: 'E-mail corporativo',
          type: 'email',
          required: true,
          hint: 'O login é gerado pela parte anterior ao @.',
        },
        { key: 'registration', label: 'Matrícula' },
        { key: 'position', label: 'Cargo' },
        { key: 'department', label: 'Setor' },
        {
          key: 'branchId',
          label: 'Filial',
          required: true,
          options: (catalog?.branches || [])
            .filter((b: any) => user.role === 'SUPERADMIN' || b.id === user.branchId)
            .map((b: any) => ({ value: b.id, label: `${b.code} — ${b.name}` })),
        },
        {
          key: 'role',
          label: 'Perfil de acesso',
          required: true,
          options: Object.entries(roleNames)
            .filter(([k]) => user.role === 'SUPERADMIN' || !['SUPERADMIN', 'ADMIN'].includes(k))
            .map(([value, label]) => ({ value, label })),
        },
        ...(record?.pendingApproval ? [] : [{ key: 'active', label: 'Conta ativa', type: 'checkbox' }]),
      ]}
      defaults={{
        branchId: user.branchId,
        role: 'OPERATOR',
        active: true,
        department: 'Operacional',
        ...record,
      }}
      onSubmit={async (data) =>
        done(
          await save(
            record ? `/users/${record.id}` : '/users',
            {
              ...data,
              ...(record?.pendingApproval ? { active: true } : {}),
              permissions,
              ...(user.role === 'SUPERADMIN'
                ? { branchIds: [...new Set([...branchIds, data.branchId])] }
                : {}),
            },
            record ? 'PATCH' : 'POST',
          ),
        )
      }
      submit={record?.pendingApproval ? 'Aprovar cadastro' : record ? 'Salvar usuário' : 'Cadastrar e gerar credencial'}
    >
      {user.role === 'SUPERADMIN' && (
        <fieldset className="branch-grants">
          <legend>Filiais adicionais autorizadas</legend>
          <p className="muted">
            A filial principal permanece autorizada. O colaborador poderá alternar entre as unidades
            selecionadas.
          </p>
          {(catalog?.branches || [])
            .filter((b: any) => b.active)
            .map((b: any) => (
              <label className="checkbox-label" key={b.id}>
                <input
                  type="checkbox"
                  checked={branchIds.includes(b.id)}
                  onChange={(e) =>
                    setBranchIds(
                      e.target.checked
                        ? [...branchIds, b.id]
                        : branchIds.filter((id) => id !== b.id),
                    )
                  }
                />
                {b.code} — {b.name}
              </label>
            ))}
        </fieldset>
      )}
      <button type="button" className="text-button" onClick={() => setMatrix(!matrix)}>
        {matrix ? 'Ocultar' : 'Configurar'} permissões individuais
      </button>
      {matrix && (
        <div className="permission-matrix table-scroll">
          <table>
            <thead>
              <tr>
                <th>Módulo</th>
                {actions.map((a) => (
                  <th key={a}>{a}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {modules.map((m) => (
                <tr key={m}>
                  <td>{m}</td>
                  {actions.map((a) => (
                    <td key={a}>
                      {['arrive','unload','schedule','treat'].includes(a)&&m!=='operational'?'—':
                      <Select
                        aria-label={`${m} ${a}`}
                        value={
                          permissions[`${m}:${a}`] === undefined
                            ? 'inherit'
                            : String(permissions[`${m}:${a}`])
                        }
                        onChange={(e) => {
                          const p = { ...permissions };
                          if (e.target.value === 'inherit') delete p[`${m}:${a}`];
                          else p[`${m}:${a}`] = e.target.value === 'true';
                          setPermissions(p);
                        }}
                      >
                        <option value="inherit">Perfil</option>
                        <option value="true">Permitir</option>
                        <option value="false">Negar</option>
                      </Select>
                      }
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </BasicForm>
  );
}
export function OperationDialog({
  type,
  record,
  onClose,
}: {
  type: string;
  record?: any;
  onClose: () => void;
}) {
  const { refresh } = usePortal();
  const { toast } = useFeedback();
  const [result, setResult] = useState<any>(null);
  const done = async (r?: any) => {
    await refresh();
    toast(type === 'user' && record?.pendingApproval ? 'Cadastro aprovado. ' + record.name + ' já pode acessar o portal.' : 'Operação realizada com sucesso.');
    if (r?.temporaryPassword) {
      setResult(r);
      return;
    }
    onClose();
  };
  const title: Record<string, string> = {
    user: record?.pendingApproval ? 'Revisar solicitação de acesso' : 'Usuário e permissões',
    userReset: 'Redefinir acesso',
    account: 'Meu perfil',
    'mfa-reset': 'Recuperar autenticador',
    audit: 'Detalhes da auditoria',
  };
  let content: ReactNode;
  if (result?.temporaryPassword)
    content = (
      <div className="credential-box">
        <ShieldCheck size={36} />
        <h3>Credencial temporária gerada</h3>
        <p>
          Ela será exibida apenas nesta janela. Entregue pelo canal corporativo seguro. O primeiro
          acesso exige uma nova senha.
        </p>
        <Field label="Login">
          <input readOnly value={result.user?.username || result.username} />
        </Field>
        <Field label="Senha temporária">
          <input readOnly value={result.temporaryPassword} />
        </Field>
        <Button
          onClick={async () => {
            await navigator.clipboard.writeText(result.temporaryPassword);
            toast('Senha copiada.');
          }}
        >
          <Copy size={16} />
          Copiar senha
        </Button>
        <p className="muted">A senha atual de um colaborador nunca pode ser consultada.</p>
      </div>
    );
  else if (entityFields[type])
    content = (
      <BasicForm
        fields={entityFields[type]}
        defaults={{
          active: true,
          ...record,
        }}
        onSubmit={async (data) =>
          done(
            await save(
              `/catalog/${type}${record ? '/' + record.id : ''}`,
              data,
              record ? 'PATCH' : 'POST',
            ),
          )
        }
        submit="Salvar cadastro"
      />
    );
  else if (type === 'user') content = <UserForm record={record} done={done} />;
  else if (type === 'userReset')
    content = (
      <BasicForm
        fields={[]}
        onSubmit={async () => done(await save(`/users/${record.id}/reset`, {}))}
        warning={`Todas as sessões de ${record.name} serão revogadas e uma nova senha temporária será gerada.`}
        submit="Gerar nova senha temporária"
      />
    );
  else if (type === 'account') content = <AccountPanel/>;
  else if (type === 'mfa-reset') content = <BasicForm fields={[{key:'reason',label:'Justificativa',type:'textarea',required:true}]} onSubmit={async data=>{await save('/users/'+record.id+'/mfa-reset',data);await done();}} submit="Recuperar autenticador"/>;
  else if (type === 'audit')
    content = (
      <>
        <dl className="detail-grid">
          <div>
            <dt>Ação</dt>
            <dd>{record.action}</dd>
          </div>
          <div>
            <dt>Data</dt>
            <dd>{date(record.createdAt)}</dd>
          </div>
          <div>
            <dt>Justificativa</dt>
            <dd>{record.justification || '—'}</dd>
          </div>
        </dl>
        <h3>Valores anteriores</h3>
        <pre>{JSON.stringify(record.before, null, 2) || '—'}</pre>
        <h3>Valores posteriores</h3>
        <pre>{JSON.stringify(record.after, null, 2) || '—'}</pre>
      </>
    );
  else content = <Empty title="Cadastro indisponível" />;
  return (
    <Modal
      wide={!['userReset', 'reverse', 'approve', 'returnReceive', 'qr', 'account'].includes(type)}
      title={title[type] || `${record ? 'Editar' : 'Novo cadastro'} · ${type}`}
      subtitle={type === 'user' && record?.pendingApproval ? 'Confira os dados e escolha o perfil de acesso antes de aprovar.' : record?.code || 'Patrus Portal Operacional · SSA'}
      onClose={onClose}
    >
      {type === 'user' && record?.pendingApproval && <div className="approval-identity">
        <span aria-hidden="true">{String(record.name).trim().split(/\s+/).slice(0,2).map(part => part[0]).join('')}</span>
        <div><strong>{record.name}</strong><small>{[record.branch?.code,record.department,record.position].filter(Boolean).join(' · ')}</small></div>
      </div>}
      {content}
    </Modal>
  );
}
