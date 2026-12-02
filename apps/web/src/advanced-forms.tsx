import { uuid } from './id';
import { lazy, Suspense, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Plus, Trash2, ShieldCheck, Download, KeyRound, CheckCircle2 } from 'lucide-react';
import { usePortal, PasswordForm } from './App';
import { api, save, query, iso, today, number, date, can, labels, roleNames } from './api';
import { Modal, Button, Field, Select, Badge, Empty, Skeleton, useFeedback } from './ui';
import { BasicForm, type FieldDef } from './forms';
import { Lookup } from './Lookup';
const QrScanner = lazy(() => import('./QrScanner').then(module => ({ default: module.QrScanner })));
export const advancedTypes = [
  'return',
  'incoming-transfer',
  'stock-action',
  'approve-action',
  'liability',
  'approve-liability',
  'maintenance',
  'maintenance-update',
  'edit-document',
  'cancel-document',
  'cancel-return',
  'dispatch-return',
  'profile',
  'scan',
  'account',
  'mfa-reset',
];
function useOptions() {
  const { user } = usePortal();
  return useQuery({
    queryKey: ['advanced-options'],
    queryFn: async () => {
      const pairs = await Promise.all(
        ['branches', 'jacks', 'pallet-types']
          .filter((type) => can(user, type))
          .map(async (type) => [type, (await api(`/list/${type}?limit=100`)).rows]),
      );
      return Object.fromEntries(pairs);
    },
  });
}
function AdvancedReturn({ record, done }: { record?: any; done: () => Promise<void> }) {
  const { user } = usePortal();
  const [kind, setKind] = useState(record?.kind || 'DRIVER'),
    [direction, setDirection] = useState(record?.direction || 'INBOUND'),
    [party, setParty] = useState(record?.counterpartyId || ''),
    [type, setType] = useState(''),
    [good, setGood] = useState(0),
    [damaged, setDamaged] = useState(0),
    [manual, setManual] = useState(false),
    [stage, setStage] = useState(record?.direction === 'OUTBOUND' ? 'IN_TRANSIT' : 'RECEIVED'),
    [custom, setCustom] = useState<Record<string, { good: number; damaged: number }>>({});
  const key = useRef(uuid());
  const { data: obs = [], isPending } = useQuery({
    queryKey: ['return-obligations', kind, direction],
    queryFn: () => api(`/obligations?${query({ kind, direction, open: 'true' })}`),
  });
  const parties = [
      ...new Map(
        obs.map((o: any) => [o.partyId, { id: o.partyId, name: o.counterparty }]),
      ).values(),
    ] as any[],
    pending = obs.filter((o: any) => o.partyId === party && o.free > 0),
    types = [...new Map(pending.map((o: any) => [o.palletTypeId, o.palletType])).values()] as any[],
    rows = pending.filter((o: any) => o.palletTypeId === type);
  let g = good,
    d = damaged;
  const automatic = rows
    .map((o: any) => {
      const a = Math.min(g, o.free);
      g -= a;
      const b = Math.min(d, o.free - a);
      d -= b;
      return { obligationId: o.id, good: a, damaged: b };
    })
    .filter((a: any) => a.good + a.damaged > 0);
  const allocations = manual
    ? Object.entries(custom)
        .filter(([, a]) => a.good + a.damaged > 0)
        .map(([obligationId, a]) => ({ obligationId, ...a }))
    : automatic;
  return (
    <>
      <div className="form-grid">
        <Field label="Responsabilidade">
          <Select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setDirection('INBOUND');
              setParty('');
              setType('');
            }}
          >
            <option value="DRIVER">Motorista</option>
            <option value="BRANCH">Filial</option>
          </Select>
        </Field>
        {kind === 'BRANCH' && (
          <Field label="Sentido da devolução">
            <Select
              value={direction}
              onChange={(e) => {
                setDirection(e.target.value);
                setStage(e.target.value === 'OUTBOUND' ? 'IN_TRANSIT' : 'RECEIVED');
                setParty('');
                setType('');
                setCustom({});
              }}
            >
              <option value="INBOUND">Receber paletes que devem à nossa filial</option>
              <option value="OUTBOUND">Devolver paletes que nossa filial deve</option>
            </Select>
          </Field>
        )}
        <Field label={kind === 'DRIVER' ? 'Motorista' : 'Filial contraparte'}>
          <Select
            value={party}
            onChange={(e) => {
              setParty(e.target.value);
              setType('');
              setCustom({});
            }}
          >
            <option value="">Selecione...</option>
            {parties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Tipo de palete">
          <Select
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setCustom({});
            }}
          >
            <option value="">Selecione...</option>
            {types.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {isPending && <Skeleton />}
      <div className="form-grid">
        <Field label="Quantidade em boas condições">
          <input
            type="number"
            min={0}
            max={1000000}
            step={1}
            value={good}
            onChange={(e) => setGood(Number(e.target.value))}
          />
        </Field>
        <Field label="Quantidade danificada">
          <input
            type="number"
            min={0}
            max={1000000}
            step={1}
            value={damaged}
            onChange={(e) => setDamaged(Number(e.target.value))}
          />
        </Field>
      </div>
      <div className="section-top">
        <div>
          <h3>Distribuição antes da confirmação</h3>
          <p>FIFO sobre saldos livres, descontando devoluções já reservadas.</p>
        </div>
        {can(user, 'returns', 'approve') && (
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={manual}
              onChange={(e) => {
                setManual(e.target.checked);
                setCustom(
                  Object.fromEntries(
                    automatic.map((a: any) => [
                      a.obligationId,
                      { good: a.good, damaged: a.damaged },
                    ]),
                  ),
                );
              }}
            />
            Distribuição manual autorizada
          </label>
        )}
      </div>
      <div className="table-scroll allocation-table">
        <table>
          <thead>
            <tr>
              <th>Documento / RPS</th>
              <th>Prazo</th>
              <th>Saldo livre</th>
              <th>Boas</th>
              <th>Danificadas</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((o: any) => {
              const a = allocations.find((a: any) => a.obligationId === o.id) || {
                good: 0,
                damaged: 0,
              };
              return (
                <tr key={o.id}>
                  <td>
                    <strong>{o.document}</strong>
                    <small>{o.rps}</small>
                  </td>
                  <td>{date(o.dueDate)}</td>
                  <td>{number(o.free)}</td>
                  {['good', 'damaged'].map((k) => (
                    <td key={k}>
                      {manual ? (
                        <input
                          aria-label={`${k} ${o.document}`}
                          type="number"
                          min={0}
                          value={(custom[o.id] as any)?.[k] || 0}
                          onChange={(e) =>
                            setCustom({
                              ...custom,
                              [o.id]: {
                                good: custom[o.id]?.good || 0,
                                damaged: custom[o.id]?.damaged || 0,
                                [k]: Number(e.target.value),
                              },
                            })
                          }
                        />
                      ) : (
                        number((a as any)[k])
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && <Empty title="Selecione um responsável e tipo com saldo livre" />}
      </div>
      <Field label="Etapa do retorno">
        <Select value={stage} onChange={(e) => setStage(e.target.value)}>
          <option value="PLANNED">Previsão — sem movimentação física</option>
          <option value="IN_TRANSIT">Expedido — em trânsito, sem baixa da dívida</option>
          {(direction === 'INBOUND' || can(user, 'returns', 'approve')) && (
            <option value="RECEIVED">Recebido e conferido — baixar a dívida</option>
          )}
        </Select>
      </Field>
      <BasicForm
        fields={[
          ...(kind === 'BRANCH'
            ? [
                { key: 'rps', label: 'RPS de retorno', required: true },
                { key: 'rpsDate', label: 'Emissão da RPS de retorno', type: 'date' },
              ]
            : []),
          { key: 'date', label: 'Data da devolução', type: 'date', required: true },
          { key: 'expectedAt', label: 'Previsão de chegada', type: 'date' },
          { key: 'vehicle', label: 'Placa do veículo de retorno' },
          { key: 'trailer', label: 'Placa da carreta' },
          { key: 'driver', label: 'Motorista do retorno' },
          { key: 'checker', label: 'Conferente responsável', required: true },
          {
            key: 'source',
            label: 'Comprovação do recebimento',
            required: direction === 'OUTBOUND' && stage === 'RECEIVED',
            full: true,
          },
          { key: 'notes', label: 'Observações', type: 'textarea', full: true },
        ]}
        defaults={{ date: today(), rpsDate: today(), checker: user.name }}
        onSubmit={async (data) => {
          if (!party || !type || !allocations.length)
            throw new Error('Selecione responsável, tipo e quantidade.');
          if (!manual && (g || d))
            throw new Error('O retorno excede o saldo disponível para alocação.');
          await save(
            '/returns',
            {
              ...data,
              kind,
              direction,
              counterpartyId: party,
              planned: stage === 'PLANNED',
              inTransit: stage === 'IN_TRANSIT',
              manual,
              allocations,
            },
            'POST',
            key.current,
          );
          await done();
        }}
        warning={
          direction === 'OUTBOUND'
            ? 'Ao expedir, o estoque disponível da sua filial diminui; a dívida só é baixada após confirmação de recebimento pela filial credora.'
            : 'A previsão reserva o saldo. Apenas o recebimento físico conferido retorna paletes disponíveis e abate a obrigação.'
        }
        submit="Confirmar devolução"
      />
    </>
  );
}
function IncomingTransfer({ done }: { done: () => Promise<void> }) {
  const { user } = usePortal(),
    { data: options } = useOptions();
  const [items, setItems] = useState([{ palletTypeId: '', quantity: 1 }]);
  const key = useRef(uuid());
  const due = new Date();
  due.setDate(due.getDate() + 7);
  return (
    <BasicForm
      fields={[
        {
          key: 'originId',
          label: 'Filial remetente',
          required: true,
          options: (options?.branches || [])
            .filter((b: any) => b.id !== user.branchId)
            .map((b: any) => ({ value: b.id, label: `${b.code} — ${b.name}` })),
        },
        { key: 'rps', label: 'RPS original', required: true },
        { key: 'date', label: 'Data da expedição', type: 'date', required: true },
        { key: 'rpsDate', label: 'Emissão da RPS', type: 'date', required: true },
        { key: 'dueDate', label: 'Prazo de devolução', type: 'date', required: true },
        { key: 'driver', label: 'Motorista', required: true },
        { key: 'tractor', label: 'Placa do cavalo', required: true },
        { key: 'trailer', label: 'Placa da carreta', required: true },
        { key: 'checker', label: 'Conferente', required: true },
        {
          key: 'confirmationSource',
          label: 'Origem da confirmação da expedição',
          required: true,
          full: true,
        },
        { key: 'manifest', label: 'Manifesto' },
        { key: 'notes', label: 'Observações', type: 'textarea', full: true },
      ]}
      defaults={{
        date: today(),
        rpsDate: today(),
        dueDate: due.toISOString().slice(0, 10),
        checker: user.name,
      }}
      onSubmit={async (data) => {
        await save(
          '/transfers',
          { ...data, destinationId: user.branchId, items },
          'POST',
          key.current,
        );
        await done();
      }}
      warning="Registre somente uma expedição externa comprovada. A conferência física na sua filial é uma etapa separada, na tabela de transferências."
      submit="Registrar transferência recebida"
    >
      <div className="item-editor">
        {items.map((item, i) => (
          <div className="item-row" key={i}>
            <Field label="Tipo de palete">
              <Select
                required
                value={item.palletTypeId}
                onChange={(e) =>
                  setItems(
                    items.map((r, j) => (j === i ? { ...r, palletTypeId: e.target.value } : r)),
                  )
                }
              >
                <option value="">Selecione...</option>
                {options?.['pallet-types']?.map((p: any) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Quantidade enviada">
              <input
                type="number"
                required
                min={1}
                value={item.quantity}
                onChange={(e) =>
                  setItems(
                    items.map((r, j) => (j === i ? { ...r, quantity: Number(e.target.value) } : r)),
                  )
                }
              />
            </Field>
            <button
              type="button"
              className="icon-button"
              disabled={items.length === 1}
              onClick={() => setItems(items.filter((_, j) => j !== i))}
            >
              <Trash2 size={17} />
            </button>
          </div>
        ))}
        <Button
          type="button"
          variant="ghost"
          onClick={() => setItems([...items, { palletTypeId: '', quantity: 1 }])}
        >
          <Plus size={15} />
          Adicionar tipo
        </Button>
      </div>
    </BasicForm>
  );
}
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
              'transfer',
              'return',
              'discrepancy',
              'due',
              'overdue',
              'stock',
              'adjustment',
              'maintenance',
              'collection',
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
                      transfer: 'Transferências',
                      return: 'Retornos',
                      discrepancy: 'Divergências',
                      due: 'Prazos próximos',
                      overdue: 'Atrasos',
                      stock: 'Estoque',
                      adjustment: 'Ajustes',
                      maintenance: 'Manutenções',
                      collection: 'Cobranças',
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
function Profile({ record }: { record: any }) {
  const { data, isPending, error } = useQuery({
    queryKey: ['profile', record.kind, record.id],
    queryFn: () => api(`/profiles/${record.kind}/${record.id}`),
  });
  const { open } = usePortal();
  if (isPending) return <Skeleton />;
  if (error) return <div className="inline-error">{(error as Error).message}</div>;
  const s = data?.summary;
  return (
    <>
      <h2>{data.entity.name || data.entity.code || data.entity.plate}</h2>
      {s && (
        <div className="summary-grid">
          {[
            ['Entregues', s.delivered],
            ['Devolvidos', s.returned],
            ['Pendentes', s.pending],
            ['Em atraso', s.overdue],
          ].map(([label, value]) => (
            <div className="summary-card" key={String(label)}>
              <span>{label}</span>
              <strong>{number(Number(value))}</strong>
            </div>
          ))}
        </div>
      )}
      <p className="muted">
        {data.entity.carrier || data.entity.location} · Último retorno: {date(s?.lastReturn)}
        {s?.vehicles?.length ? ` · Placas utilizadas: ${s.vehicles.join(', ')}` : ''}
      </p>
      {data.dispatches && (
        <>
          <h3>Histórico de saídas</h3>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Documento</th>
                  <th>Data</th>
                  <th>Veículo</th>
                  <th>Prazo</th>
                  <th>Situação</th>
                </tr>
              </thead>
              <tbody>
                {data.dispatches.map((d: any) => (
                  <tr key={d.id}>
                    <td>
                      <button
                        className="text-button"
                        onClick={() =>
                          open('detail', {
                            ...d,
                            module: 'dispatches',
                            name: d.driver.name,
                            plate: d.vehicle.plate,
                          })
                        }
                      >
                        {d.code}
                      </button>
                    </td>
                    <td>{date(d.date)}</td>
                    <td>{d.vehicle.plate}</td>
                    <td>{date(d.dueDate)}</td>
                    <td>
                      <Badge status={d.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {data.returns && (
        <>
          <h3>Histórico de devoluções</h3>
          <div className="timeline">
            {data.returns.map((r: any) => (
              <div key={r.id}>
                <i />
                <span>
                  <strong>
                    {r.code} · {date(r.receivedAt || r.date)}
                  </strong>
                  <small>
                    {r.allocations.reduce((s: number, a: any) => s + a.good + a.damaged, 0)} paletes
                    · {labels[r.status]}
                  </small>
                </span>
              </div>
            ))}
          </div>
        </>
      )}
      {data.movements && (
        <>
          <h3>Movimentações e manutenções</h3>
          <div className="timeline">
            {data.movements.map((m: any) => (
              <div key={m.id}>
                <i />
                <span>
                  <strong>{labels[m.kind] || m.kind}</strong>
                  <small>
                    {m.responsible} · {date(m.createdAt)}
                  </small>
                  <p>{m.notes}</p>
                </span>
              </div>
            ))}
          </div>
        </>
      )}
      {data.equipment?.length>0&&<section><h3>Retiradas e devoluções de paleteiras</h3>{data.equipment.map((m:any)=><p key={m.id}>{date(m.createdAt)} · {m.jack.code} · <Badge status={m.kind}/> · {m.condition}</p>)}</section>}
      {data.collections?.length > 0 && (
        <>
          <h3>Cobranças e respostas</h3>
          {data.collections.map((c: any) => (
            <div className="notice" key={c.id}>
              <span>
                <strong>{c.subject}</strong>
                <p>
                  {labels[c.status]} · {date(c.createdAt)}
                </p>
                {c.history.map((h: any) => (
                  <p key={h.id}>
                    {date(h.createdAt)} — {h.note}
                  </p>
                ))}
              </span>
            </div>
          ))}
        </>
      )}
    </>
  );
}
export function AdvancedDialog({
  type,
  record,
  onClose,
}: {
  type: string;
  record?: any;
  onClose: () => void;
}) {
  const { user, refresh } = usePortal(),
    { toast } = useFeedback(),
    { data: o } = useOptions();
  const key = useRef(uuid());
  const navigate = useNavigate();
  const done = async () => {
    await refresh();
    toast('Operação confirmada.');
    onClose();
  };
  const option = (type: string) =>
    (o?.[type] || []).map((r: any) => ({
      value: r.id,
      label:
        type === 'branches'
          ? `${r.code} — ${r.name}`
          : type === 'jacks'
            ? `${r.code} · ${r.location}`
            : r.name,
    }));
  let content: React.ReactNode;
  const titles: Record<string, string> = {
    return: 'Registrar devolução',
    'incoming-transfer': 'Registrar transferência recebida',
    'stock-action': 'Aquisição, movimentação ou descarte',
    'approve-action': 'Aprovar movimentação de estoque',
    liability: 'Solicitar baixa administrativa',
    'approve-liability': 'Aprovar baixa de obrigação',
    maintenance: 'Agendar manutenção',
    'maintenance-update': 'Tratar ordem de manutenção',
    'edit-document': 'Editar campos autorizados',
    'cancel-document': 'Cancelar documento',
    'cancel-return': 'Cancelar retorno em planejamento ou trânsito',
    'dispatch-return': 'Confirmar expedição do retorno',
    profile: 'Perfil operacional',
    scan: 'Ler identificação de paleteira',
    account: 'Meu perfil e segurança',
    'mfa-reset': 'Recuperar autenticador do colaborador',
  };
  if (type === 'return') content = <AdvancedReturn record={record} done={done} />;
  else if (type === 'incoming-transfer') content = <IncomingTransfer done={done} />;
  else if (type === 'account') content = <AccountPanel />;
  else if (type === 'profile') content = <Profile record={record} />;
  else if (type === 'scan')
    content = (
      <Suspense fallback={<p role="status">Carregando leitor de QR Code…</p>}>
        <QrScanner onRead={(id) => {
          navigate(`/jacks?equipment=${id}`);
          onClose();
        }}/>
      </Suspense>
    );
  else if (type === 'stock-action')
    content = (
      <BasicForm
        fields={[
          {
            key: 'kind',
            label: 'Operação',
            options: Object.entries({
              PURCHASE: 'Compra ou aquisição',
              RESERVE: 'Reservar para expedição',
              UNRESERVE: 'Liberar reserva',
              QUARANTINE: 'Encaminhar à quarentena',
              MAINTENANCE: 'Encaminhar à manutenção',
              REPAIR: 'Retorno da manutenção',
              QUALITY_RELEASE: 'Liberar quarentena',
              DAMAGE: 'Classificar como danificado',
              DISCARD: 'Descarte autorizado',
            }).map(([value, label]) => ({ value, label })),
          },
          {
            key: 'palletTypeId',
            label: 'Tipo de palete',
            required: true,
            options: option('pallet-types'),
          },
          { key: 'quantity', label: 'Quantidade', type: 'number', min: 1, required: true },
          {
            key: 'reason',
            label: 'Justificativa e evidências',
            type: 'textarea',
            required: true,
            full: true,
          },
        ]}
        onSubmit={async (d) => {
          await save('/stock-actions', d, 'POST', key.current);
          await done();
        }}
        submit="Solicitar aprovação"
        warning="Toda alteração é registrada no razão e exige aprovação antes de afetar o estoque."
      />
    );
  else if (['approve-action', 'approve-liability'].includes(type))
    content = (
      <BasicForm
        fields={[
          {
            key: 'approve',
            label: 'Decisão',
            options: [
              { value: 'true', label: 'Aprovar' },
              { value: 'false', label: 'Rejeitar' },
            ],
          },
        ]}
        onSubmit={async (d) => {
          await save(
            `/${type === 'approve-action' ? 'stock-actions' : 'liability-adjustments'}/${record.id}/approve`,
            { approve: d.approve === 'true' },
            'POST',
            key.current,
          );
          await done();
        }}
        warning={`Quantidade: ${record.quantity}. Justificativa: ${record.reason}.`}
      />
    );
  else if (type === 'liability')
    content = (
      <BasicForm
        fields={[
          {
            key: 'quantity',
            label: 'Quantidade a baixar',
            type: 'number',
            min: 1,
            max: record.pending,
            required: true,
          },
          {
            key: 'reason',
            label: 'Autorização formal e justificativa',
            type: 'textarea',
            required: true,
            full: true,
          },
        ]}
        defaults={{ quantity: record.pending }}
        onSubmit={async (d) => {
          await save(
            '/liability-adjustments',
            { ...d, obligationId: record.id },
            'POST',
            key.current,
          );
          await done();
        }}
        warning="Esta solicitação quita responsabilidade mediante aprovação. Ela não declara retorno físico nem acrescenta estoque disponível."
        submit="Solicitar baixa autorizada"
      />
    );
  else if (type === 'maintenance')
    content = (
      <BasicForm
        fields={[
          { key: 'jackId', label: 'Equipamento', required: true, options: option('jacks') },
          {
            key: 'kind',
            label: 'Tipo de manutenção',
            options: [
              { value: 'PREVENTIVE', label: 'Preventiva' },
              { value: 'CORRECTIVE', label: 'Corretiva' },
            ],
          },
          { key: 'dueDate', label: 'Data programada', type: 'date', required: true },
          { key: 'responsible', label: 'Responsável', required: true },
          {
            key: 'intervalDays',
            label: 'Recorrência em dias (0 = sem recorrência)',
            type: 'number',
            min: 0,
            max: 3650,
          },
          { key: 'notes', label: 'Serviço previsto / ocorrências', type: 'textarea', full: true },
        ]}
        defaults={{
          jackId: record?.jackId || record?.id,
          dueDate: today(),
          responsible: user.name,
          intervalDays: 0,
        }}
        onSubmit={async (d) => {
          await save('/maintenance', d, 'POST', key.current);
          await done();
        }}
        submit="Agendar manutenção"
      />
    );
  else if (type === 'maintenance-update')
    content = (
      <BasicForm
        fields={[
          {
            key: 'status',
            label: 'Situação',
            options: [
              { value: 'IN_PROGRESS', label: 'Em manutenção' },
              { value: 'WAITING_PARTS', label: 'Aguardando peças' },
              ...(can(user, 'jacks', 'approve')
                ? [
                    { value: 'COMPLETED', label: 'Concluir e liberar' },
                    { value: 'CANCELLED', label: 'Cancelar ordem' },
                  ]
                : []),
            ],
          },
          { key: 'wheels', label: 'Rodas aprovadas', type: 'checkbox' },
          { key: 'forks', label: 'Garfos aprovados', type: 'checkbox' },
          { key: 'hydraulics', label: 'Sistema hidráulico aprovado', type: 'checkbox' },
          { key: 'clean', label: 'Limpeza e identificação aprovadas', type: 'checkbox' },
          {
            key: 'resolution',
            label: 'Serviço realizado / peças / justificativa',
            type: 'textarea',
            required: true,
            full: true,
          },
        ]}
        defaults={{
          status: 'IN_PROGRESS',
          wheels: true,
          forks: true,
          hydraulics: true,
          clean: true,
        }}
        onSubmit={async (d) => {
          const { wheels, forks, hydraulics, clean, ...rest } = d;
          await save(
            `/maintenance/${record.id}`,
            { ...rest, version: record.version, checklist: { wheels, forks, hydraulics, clean } },
            'POST',
            key.current,
          );
          await done();
        }}
      />
    );
  else if (type === 'edit-document')
    content = (
      <BasicForm
        fields={[
          { key: 'dueDate', label: 'Prazo de devolução', type: 'date', required: true },
          { key: 'checker', label: 'Conferente', required: true },
          ...(record.module === 'dispatches'
            ? [
                { key: 'document', label: 'Documento de referência' },
                { key: 'route', label: 'Rota / destino' },
              ]
            : []),
          { key: 'notes', label: 'Observações', type: 'textarea', full: true },
          {
            key: 'reason',
            label: 'Motivo da alteração',
            type: 'textarea',
            required: true,
            full: true,
          },
        ]}
        defaults={{ ...record, dueDate: record.dueDate.slice(0, 10) }}
        onSubmit={async (d) => {
          await save(
            `/operations/${record.module}/${record.id}`,
            { ...d, version: record.version },
            'PATCH',
            key.current,
          );
          await done();
        }}
        warning="Quantidade, responsabilidade e documentos confirmados são preservados. A versão é conferida para impedir sobrescrita simultânea."
      />
    );
  else if (type === 'dispatch-return')
    content = (
      <BasicForm
        fields={[]}
        onSubmit={async () => {
          await save(`/returns/${record.id}/dispatch`, {}, 'POST', key.current);
          await done();
        }}
        warning="Confirme a saída física. A obrigação permanece em aberto até a conferência no destino."
        submit="Confirmar expedição"
      />
    );
  else
    content = (
      <BasicForm
        fields={[
          {
            key: 'note',
            label: 'Justificativa formal',
            type: 'textarea',
            required: true,
            full: true,
          },
        ]}
        onSubmit={async (d) => {
          if (type === 'mfa-reset') await save(`/users/${record.id}/mfa-reset`, { reason: d.note });
          else
            await save(
              type === 'cancel-return'
                ? `/returns/${record.id}/cancel`
                : `/operations/${record.module}/${record.id}/cancel`,
              { note: d.note },
              'POST',
              key.current,
            );
          await done();
        }}
        warning={
          type === 'mfa-reset'
            ? 'Todas as sessões do colaborador serão encerradas. A recuperação exige confirmação de identidade pelo canal corporativo.'
            : 'A operação fica no histórico. Uma confirmação já recebida deve ser tratada por estorno.'
        }
        submit="Confirmar operação"
      />
    );
  return (
    <Modal
      wide={
        !['scan', 'cancel-document', 'cancel-return', 'dispatch-return', 'mfa-reset'].includes(type)
      }
      title={titles[type] || type}
      subtitle={record?.code || `Filial ${user.branch.code} · ${user.name}`}
      onClose={onClose}
    >
      {content}
    </Modal>
  );
}
