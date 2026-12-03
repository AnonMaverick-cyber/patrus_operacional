import { uuid } from './id';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { useQuery } from '@tanstack/react-query';
import {
  Plus,
  Trash2,
  Upload,
  Download,
  Copy,
  ExternalLink,
  ShieldCheck,
  FileText,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { usePortal, PasswordForm } from './App';
import { api, save, query, today, iso, number, date, can, roleNames, labels } from './api';
import { Modal, Button, Field, Select, Badge, Skeleton, Empty, useFeedback } from './ui';
import { Lookup } from './Lookup';
import { AdvancedDialog, advancedTypes } from './advanced-forms';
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
const options = (values: string[]) => values.map((v) => ({ value: v, label: labels[v] || v }));
const entityFields: Record<string, FieldDef[]> = {
  drivers: [
    { key: 'name', label: 'Nome completo', required: true },
    { key: 'registration', label: 'Código / matrícula' },
    { key: 'carrier', label: 'Transportadora / agregado' },
    { key: 'phone', label: 'Telefone corporativo' },
    { key: 'active', label: 'Cadastro ativo', type: 'checkbox' },
  ],
  vehicles: [
    { key: 'plate', label: 'Placa', required: true, hint: 'ABC1234 ou ABC1D23' },
    { key: 'fleetCode', label: 'Código da frota' },
    {
      key: 'type',
      label: 'Tipo de veículo',
      options: options(['Caminhão', 'Cavalo mecânico', 'Carreta', 'Van', 'Utilitário']),
    },
    { key: 'brand', label: 'Marca' },
    { key: 'model', label: 'Modelo' },
    { key: 'carrier', label: 'Transportadora' },
    { key: 'active', label: 'Cadastro ativo', type: 'checkbox' },
  ],
  branches: [
    { key: 'code', label: 'Código real da filial', required: true },
    { key: 'name', label: 'Nome', required: true },
    { key: 'city', label: 'Cidade', required: true },
    { key: 'state', label: 'UF', required: true },
    { key: 'contact', label: 'Responsável operacional' },
    { key: 'email', label: 'E-mail corporativo', type: 'email' },
    { key: 'phone', label: 'Telefone' },
    { key: 'returnDays', label: 'Prazo padrão de devolução (dias)', type: 'number', min: 1 },
    { key: 'address', label: 'Endereço', full: true },
    { key: 'active', label: 'Filial ativa', type: 'checkbox' },
  ],
  'pallet-types': [
    { key: 'code', label: 'Código do tipo', required: true },
    { key: 'name', label: 'Descrição', required: true },
    { key: 'unit', label: 'Unidade de medida' },
    { key: 'dimensions', label: 'Dimensões' },
    { key: 'minimum', label: 'Estoque mínimo', type: 'number', min: 0 },
    { key: 'active', label: 'Tipo ativo', type: 'checkbox' },
  ],
  jacks: [
    { key: 'code', label: 'Código do equipamento', required: true },
    { key: 'asset', label: 'Número patrimonial' },
    { key: 'type', label: 'Tipo', options: options(['Manual', 'Elétrica', 'Outro']) },
    { key: 'brand', label: 'Marca' },
    { key: 'model', label: 'Modelo' },
    { key: 'serial', label: 'Número de série' },
    { key: 'capacity', label: 'Capacidade (kg)', type: 'number', min: 1 },
    { key: 'location', label: 'Localização / setor', required: true },
    { key: 'responsible', label: 'Responsável' },
    {
      key: 'condition',
      label: 'Estado de conservação',
      options: options(['Bom', 'Regular', 'Requer avaliação']),
    },
    { key: 'maintenanceDue', label: 'Próxima manutenção', type: 'date' },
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
            {['driverId', 'vehicleId'].includes(f.key) ? (
              <Controller
                name={f.key}
                control={control}
                render={({ field }) => (
                  <Lookup
                    type={f.key === 'driverId' ? 'drivers' : 'vehicles'}
                    label={f.label}
                    value={field.value || ''}
                    onChange={field.onChange}
                    required={f.required}
                    initialLabel={f.options?.find((o) => o.value === field.value)?.label}
                  />
                )}
              />
            ) : f.options ? (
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
        ['drivers', 'vehicles', 'branches', 'jacks', 'pallet-types']
          .filter((t) => can(user, t))
          .map(async (t) => [t, (await api(`/list/${t}?limit=100`)).rows]),
      );
      return Object.fromEntries(pairs);
    },
  });
}
const entityOptions = (rows: any[], label: (r: any) => string) =>
  rows.filter((r) => r.active !== false).map((r) => ({ value: r.id, label: label(r) }));
function ItemEditor({
  items,
  setItems,
  types,
}: {
  items: any[];
  setItems: (i: any[]) => void;
  types: any[];
}) {
  return (
    <div className="item-editor">
      <div className="section-top">
        <h3>Itens da movimentação</h3>
        <Button
          type="button"
          variant="ghost"
          onClick={() => setItems([...items, { palletTypeId: '', quantity: 1 }])}
        >
          <Plus size={14} />
          Adicionar tipo
        </Button>
      </div>
      {items.map((item, i) => (
        <div className="item-row" key={i}>
          <Field label="Tipo de palete">
            <Select
              required
              value={item.palletTypeId}
              onChange={(e) =>
                setItems(
                  items.map((x, j) => (j === i ? { ...x, palletTypeId: e.target.value } : x)),
                )
              }
            >
              <option value="">Selecione um tipo...</option>
              {types
                .filter((t) => t.active)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Quantidade">
            <input
              type="number"
              required
              min={1}
              step={1}
              max={1000000}
              value={item.quantity}
              onChange={(e) =>
                setItems(
                  items.map((x, j) => (j === i ? { ...x, quantity: Number(e.target.value) } : x)),
                )
              }
            />
          </Field>
          <button
            type="button"
            className="icon-button danger"
            disabled={items.length === 1}
            title="Remover item"
            onClick={() => setItems(items.filter((_, j) => j !== i))}
          >
            <Trash2 size={17} />
          </button>
        </div>
      ))}
    </div>
  );
}
function ShipmentForm({ transfer = false, done }: { transfer?: boolean; done: (r?: any) => void }) {
  const { user } = usePortal(),
    { data: catalog, isPending } = useCatalogs();
  const [items, setItems] = useState([{ palletTypeId: '', quantity: 1 }]);
  const key = useRef(uuid());
  const operationTime = useRef(new Date().toISOString());
  const due = new Date();
  due.setDate(due.getDate() + 7);
  if (isPending || !catalog) return <Skeleton />;
  const fields: FieldDef[] = transfer
    ? [
        {
          key: 'destinationId',
          label: 'Filial de destino',
          required: true,
          options: entityOptions(
            catalog.branches.filter((b: any) => b.id !== user.branchId),
            (r) => `${r.code} — ${r.name}`,
          ),
        },
        { key: 'rps', label: 'Número da RPS', required: true },
        { key: 'rpsDate', label: 'Emissão da RPS', type: 'date', required: true },
        { key: 'date', label: 'Data de saída', type: 'date', required: true },
        { key: 'driver', label: 'Motorista', required: true },
        { key: 'tractor', label: 'Placa do cavalo', required: true },
        { key: 'trailer', label: 'Placa da carreta', required: true },
        { key: 'trip', label: 'Número da viagem' },
        {
          key: 'kind',
          label: 'Tipo de transferência',
          options: options(can(user, 'transfers', 'approve') ? ['LOAN', 'DEFINITIVE'] : ['LOAN']),
        },
        { key: 'expectedAt', label: 'Previsão de chegada', type: 'date' },
        { key: 'dueDate', label: 'Prazo de devolução', type: 'date', required: true },
        { key: 'checker', label: 'Conferente', required: true },
        { key: 'notes', label: 'Observações', type: 'textarea', full: true },
      ]
    : [
        {
          key: 'driverId',
          label: 'Motorista',
          required: true,
          options: entityOptions(
            catalog.drivers,
            (r) => `${r.name}${r.registration ? ' · ' + r.registration : ''}`,
          ),
        },
        {
          key: 'vehicleId',
          label: 'Veículo',
          required: true,
          options: entityOptions(catalog.vehicles, (r) => `${r.plate} · ${r.type}`),
        },
        ...(can(user,'jacks','create') ? [{key:'jackId',label:'Paleteira vinculada',options:[{value:'',label:'Sem paleteira'},...(catalog.jacks||[]).filter((j:any)=>j.status==='AVAILABLE').map((j:any)=>({value:j.id,label:j.code}))]}, {key:'jackChecked',label:'Conferi as rodas, os garfos, a hidráulica e a limpeza da paleteira vinculada',type:'checkbox'}] : []),
        { key: 'trailer', label: 'Placa da carreta (se aplicável)' },
        { key: 'route', label: 'Rota / destino' },
        { key: 'date', label: 'Data de saída', type: 'date', required: true },
        { key: 'dueDate', label: 'Prazo de devolução', type: 'date', required: true },
        { key: 'document', label: 'Documento de referência' },
        { key: 'trip', label: 'Número da viagem' },
        { key: 'checker', label: 'Conferente responsável', required: true },
        { key: 'notes', label: 'Observações', type: 'textarea', full: true },
      ];
  return (
    <>
      <div className="notice">
        <BuildingIcon />
        <span>
          Origem:{' '}
          <strong>
            {user.branch.code} — {user.branch.name}
          </strong>{' '}
          · Operador: <strong>{user.name}</strong>
        </span>
      </div>
      <BasicForm
        fields={fields}
        defaults={{
          date: today(),
          rpsDate: today(),
          dueDate: new Intl.DateTimeFormat('en-CA').format(due),
          checker: user.name,
          kind: 'LOAN',
        }}
        onSubmit={async (data) => {
          const result = await save(
            transfer ? '/transfers' : '/dispatches',
            {
              ...data, jackId:data.jackId||undefined,
              date: data.date?.slice(0, 10) === today() ? operationTime.current : data.date,
              items,
            },
            'POST',
            key.current,
          );
          done(result);
        }}
        warning={
          transfer
            ? 'A expedição reduz o estoque e registra o trânsito. O saldo devedor só será confirmado após o recebimento.'
            : 'Confira motorista, veículo, quantidade e prazo. A confirmação reduz o estoque disponível.'
        }
        submit={transfer ? 'Confirmar expedição' : 'Confirmar saída'}
      >
        <ItemEditor items={items} setItems={setItems} types={catalog['pallet-types']} />
      </BasicForm>
    </>
  );
}
function BuildingIcon() {
  return <ShieldCheck size={17} />;
}
function ReturnForm({ record, done }: { record?: any; done: () => void }) {
  const { user } = usePortal();
  const [kind, setKind] = useState(record?.kind || 'DRIVER'),
    [party, setParty] = useState(record?.counterpartyId || ''),
    [type, setType] = useState(''),
    [good, setGood] = useState(0),
    [damaged, setDamaged] = useState(0),
    [manual, setManual] = useState(false),
    [distribution, setDistribution] = useState<Record<string, { good: number; damaged: number }>>(
      {},
    );
  const key = useRef(uuid());
  const { data: obs = [], isPending } = useQuery({
    queryKey: ['return-obligations', kind],
    queryFn: () => api(`/obligations?${query({ kind, open: 'true' })}`),
  });
  const parties = [
    ...new Map(
      obs.map((o: any) => [o.counterpartyId, { value: o.counterpartyId, label: o.counterparty }]),
    ).values(),
  ] as { value: string; label: string }[];
  const available = obs.filter((o: any) => o.counterpartyId === party && o.pending > 0);
  const types = [
    ...new Map(
      available.map((o: any) => [
        o.palletTypeId,
        { value: o.palletTypeId, label: o.palletType.name },
      ]),
    ).values(),
  ] as { value: string; label: string }[];
  const selected = available.filter((o: any) => o.palletTypeId === type);
  let remainingGood = good,
    remainingDamaged = damaged;
  const automatic = selected
    .map((o: any) => {
      const a = Math.min(o.pending, remainingGood);
      remainingGood -= a;
      const b = Math.min(o.pending - a, remainingDamaged);
      remainingDamaged -= b;
      return { obligationId: o.id, good: a, damaged: b };
    })
    .filter((a: any) => a.good + a.damaged > 0);
  const allocations = manual
    ? Object.entries(distribution)
        .filter(([, a]) => a.good + a.damaged > 0)
        .map(([obligationId, a]) => ({ obligationId, ...a }))
    : automatic;
  return (
    <>
      <div className="form-grid">
        <Field label="Responsabilidade da devolução">
          <Select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setParty('');
              setType('');
              setDistribution({});
            }}
          >
            <option value="DRIVER">Motorista</option>
            <option value="BRANCH">Filial</option>
          </Select>
        </Field>
        <Field label={kind === 'DRIVER' ? 'Motorista' : 'Filial que está devolvendo'}>
          <Select
            required
            value={party}
            onChange={(e) => {
              setParty(e.target.value);
              setType('');
              setDistribution({});
            }}
          >
            <option value="">Selecione...</option>
            {parties.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Tipo de palete">
          <Select
            required
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setDistribution({});
            }}
          >
            <option value="">Selecione...</option>
            {types.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
        <div className="return-balance">
          <small>Saldo confirmado do tipo</small>
          <strong>
            {number(selected.reduce((s: number, o: any) => s + o.pending, 0))}
            <span> paletes</span>
          </strong>
        </div>
      </div>
      {isPending ? <Skeleton /> : null}
      {party && type && (
        <>
          <div className="form-grid return-quantities">
            <Field label="Quantidade em boas condições">
              <input
                aria-label="Quantidade em boas condições"
                type="number"
                min={0}
                value={good}
                onChange={(e) => setGood(Number(e.target.value))}
              />
            </Field>
            <Field label="Quantidade danificada">
              <input
                type="number"
                min={0}
                value={damaged}
                onChange={(e) => setDamaged(Number(e.target.value))}
              />
            </Field>
          </div>
          <div className="section-top">
            <div>
              <h3>Distribuição da devolução</h3>
              <p>FIFO · pendências mais antigas primeiro</p>
            </div>
            {can(user, 'returns', 'approve') && (
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={manual}
                  onChange={(e) => {
                    setManual(e.target.checked);
                    setDistribution(
                      Object.fromEntries(
                        automatic.map((a: any) => [
                          a.obligationId,
                          { good: a.good, damaged: a.damaged },
                        ]),
                      ),
                    );
                  }}
                />
                Distribuir manualmente
              </label>
            )}
          </div>
          <div className="table-scroll allocation-table">
            <table>
              <thead>
                <tr>
                  <th>Saída / RPS</th>
                  <th>Prazo</th>
                  <th>Pendente</th>
                  <th>Boas</th>
                  <th>Danificadas</th>
                </tr>
              </thead>
              <tbody>
                {selected.map((o: any) => {
                  const a = allocations.find((a: any) => a.obligationId === o.id) || {
                    good: 0,
                    damaged: 0,
                  };
                  return (
                    <tr key={o.id}>
                      <td className="strong">
                        {o.document}
                        <small>{o.rps}</small>
                      </td>
                      <td>{date(o.dueDate)}</td>
                      <td>{number(o.pending)}</td>
                      {['good', 'damaged'].map((f) => (
                        <td key={f}>
                          {manual ? (
                            <input
                              aria-label={`${f} ${o.document}`}
                              type="number"
                              min={0}
                              max={o.pending}
                              value={(distribution[o.id] as any)?.[f] || 0}
                              onChange={(e) =>
                                setDistribution({
                                  ...distribution,
                                  [o.id]: {
                                    good: distribution[o.id]?.good || 0,
                                    damaged: distribution[o.id]?.damaged || 0,
                                    [f]: Number(e.target.value),
                                  },
                                })
                              }
                            />
                          ) : (
                            number((a as any)[f])
                          )}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      <BasicForm
        fields={[
          ...(kind === 'BRANCH' ? [{ key: 'rps', label: 'RPS de retorno', required: true }] : []),
          { key: 'date', label: 'Data da devolução', type: 'date', required: true },
          { key: 'vehicle', label: 'Placa do veículo de retorno' },
          { key: 'trailer', label: 'Placa da carreta' },
          { key: 'driver', label: 'Motorista do retorno' },
          { key: 'checker', label: 'Conferente responsável', required: true },
          { key: 'source', label: 'Origem da confirmação / comprovante' },
          {
            key: 'inTransit',
            label: 'Apenas previsão / em trânsito (sem baixa)',
            type: 'checkbox',
          },
          { key: 'notes', label: 'Observações', type: 'textarea', full: true },
        ]}
        defaults={{ date: today(), checker: user.name }}
        onSubmit={async (d) => {
          if (!party || !type || !allocations.length)
            throw new Error('Selecione o responsável, tipo e uma quantidade para distribuir.');
          if (!manual && (remainingGood || remainingDamaged))
            throw new Error(
              'O retorno excede a pendência. Vincule a outra saída ou encaminhe à conferência.',
            );
          await save(
            '/returns',
            { ...d, kind, counterpartyId: party, allocations },
            'POST',
            key.current,
          );
          done();
        }}
        warning="Confira a distribuição antes de confirmar. Somente o recebimento físico reduz a dívida; danificados seguem a política da administração."
        submit="Confirmar devolução"
      />
    </>
  );
}
function CollectionForm({ done }: { done: () => void }) {
  const { user } = usePortal();
  const [kind, setKind] = useState('BRANCH'),
    [party, setParty] = useState(''),
    [selection, setSelection] = useState<string[] | null>(null);
  const { data: obs = [] } = useQuery({
    queryKey: ['collection-obligations', kind],
    queryFn: () => api(`/obligations?${query({ kind, open: 'true' })}`),
  });
  const parties = [
    ...new Map(
      obs.map((o: any) => [o.counterpartyId, { id: o.counterpartyId, name: o.counterparty }]),
    ).values(),
  ] as any[];
  const selected = obs.filter((o: any) => o.counterpartyId === party && o.pending > 0);
  return (
    <>
      <div className="form-grid">
        <Field label="Tipo de cobrança">
          <Select
            value={kind}
            onChange={(e) => {
              setKind(e.target.value);
              setParty('');
              setSelection(null);
            }}
          >
            <option value="BRANCH">Filial</option>
            <option value="DRIVER">Motorista</option>
          </Select>
        </Field>
        <Field label="Responsável pela devolução">
          <Select
            value={party}
            onChange={(e) => {
              setParty(e.target.value);
              setSelection(null);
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
      </div>
      <div className="collection-choices">
        {selected.map((o: any) => (
          <label key={o.id}>
            <input
              type="checkbox"
              checked={selection ? selection.includes(o.id) : true}
              onChange={(e) => {
                const ids = selection || selected.map((o: any) => o.id);
                setSelection(
                  e.target.checked ? [...ids, o.id] : ids.filter((id: string) => id !== o.id),
                );
              }}
            />
            <span>
              <strong>{o.document}</strong>
              <small>
                {o.palletType.name} · {date(o.dueDate)}
              </small>
            </span>
            <b>{number(o.pending)} paletes</b>
          </label>
        ))}
      </div>
      <BasicForm
        fields={[
          { key: 'responsible', label: 'Colaborador responsável', required: true },
          { key: 'nextDate', label: 'Próxima cobrança', type: 'date' },
          { key: 'expectedDate', label: 'Previsão de devolução', type: 'date' },
        ]}
        defaults={{ responsible: user.name }}
        onSubmit={async (data) => {
          await save('/collections', {
            ...data,
            kind,
            counterpartyId: party,
            obligationIds: selection || selected.map((o: any) => o.id),
          });
          done();
        }}
        submit="Gerar texto e registrar cobrança"
        warning="O portal prepara a mensagem e o histórico. O envio deve ser realizado pelo canal corporativo autorizado."
      />
    </>
  );
}
function DocumentDetails({ record }: { record: any }) {
  const { toast } = useFeedback();
  const { refresh, user } = usePortal();
  const [uploading, setUploading] = useState(false);
  const { data, isPending } = useQuery({
    queryKey: ['document', record.id],
    queryFn: () => api(`/documents/${record.id}`),
  });
  const upload = async (file?: File) => {
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      await api(`/documents/${record.id}/attachments`, { method: 'POST', body: form });
      await refresh();
      toast('Comprovante anexado.');
    } catch (e: any) {
      toast(e.message, true);
    } finally {
      setUploading(false);
    }
  };
  if (isPending) return <Skeleton />;
  const doc = data?.document || record;
  return (
    <>
      <div className="detail-heading">
        <strong>{doc.code || doc.subject || doc.rps}</strong>
        <Badge status={doc.status} />
      </div>
      <dl className="detail-grid">
        {[
          ['Documento', doc.rps || doc.document],
          ['Data', date(doc.date || doc.createdAt)],
          ['Conferente', doc.checker],
          ['Observações', doc.notes],
          ['Rota / destino', doc.route],
          ['Prazo', date(doc.dueDate)],
          ['Motorista', record.name || doc.driver],
          ['Veículo', record.plate || doc.tractor || doc.vehicle],
        ]
          .filter(([, v]) => typeof v === 'string' && v)
          .map(([k, v]) => (
            <div key={String(k)}>
              <dt>{k}</dt>
              <dd>{String(v)}</dd>
            </div>
          ))}
      </dl>
      <h3>Comprovantes e evidências</h3>
      <div className="attachment-list">
        {data?.attachments?.map((a: any) => (
          <a key={a.id} href={`/api/attachments/${a.id}`} target="_blank" rel="noreferrer">
            <FileText size={18} />
            <span>
              {a.filename}
              <small>
                {Math.ceil(a.size / 1024)} KB · {date(a.createdAt)}
              </small>
            </span>
            <Download size={16} />
          </a>
        ))}
      </div>
      {can(user, record.module || 'dispatches', 'create') && (
        <label
          className="upload-zone"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            upload(e.dataTransfer.files[0]);
          }}
        >
          <Upload size={23} />
          <strong>
            {uploading ? 'Enviando...' : 'Arraste um comprovante ou selecione o arquivo'}
          </strong>
          <small>PDF, PNG ou JPEG · até 10 MB · acesso privado</small>
          <input
            type="file"
            accept=".pdf,.png,.jpg,.jpeg"
            disabled={uploading}
            onChange={(e) => upload(e.target.files?.[0])}
          />
        </label>
      )}
      <h3>Histórico de auditoria</h3>
      <div className="timeline">
        {data?.history?.map((h: any) => (
          <div key={h.id}>
            <i />
            <span>
              <strong>{h.action}</strong>
              <small>
                {new Date(h.createdAt).toLocaleString('pt-BR', { timeZone: 'America/Bahia' })}
                {h.justification && ` · ${h.justification}`}
              </small>
            </span>
          </div>
        ))}
      </div>
    </>
  );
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
    'dashboard',
    'dispatches',
    'returns',
    'transfers',
    'stock',
    'drivers',
    'vehicles',
    'branches',
    'pallet-types',
    'jacks',
    'collections',
    'reports',
    'imports',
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
  const { user, refresh, open } = usePortal();
  const { toast } = useFeedback();
  const key = useRef(uuid());
  const [result, setResult] = useState<any>(null);
  const { data: catalog } = useCatalogs();
  const done = async (r?: any) => {
    await refresh();
    toast(type === 'user' && record?.pendingApproval ? 'Cadastro aprovado. ' + record.name + ' já pode acessar o portal.' : 'Operação realizada com sucesso.');
    if (r?.temporaryPassword) {
      setResult(r);
      return;
    }
    if (r?.id && ['dispatch', 'transfer'].includes(type)) {
      setResult({ document: r });
      return;
    }
    onClose();
  };
  const title: Record<string, string> = {
    compensation: 'Solicitar compensação entre filiais',
    compensationApprove: 'Aprovar compensação formal',
    dispatch: 'Nova saída de paletes',
    return: 'Registrar devolução',
    transfer: 'Nova transferência entre filiais',
    receive: 'Confirmar recebimento',
    returnReceive: 'Conferir retorno físico',
    resolve: 'Resolver divergência',
    adjustment: 'Solicitar ajuste de estoque',
    approve: 'Aprovar ajuste',
    reverse: 'Estornar movimentação',
    collection: 'Gerar cobrança',
    collectionHistory: 'Atualizar cobrança',
    collectionDetail: 'Extrato de cobrança',
    detail: 'Detalhes da movimentação',
    user: record?.pendingApproval ? 'Revisar solicitação de acesso' : 'Usuário e permissões',
    userReset: 'Redefinir acesso',
    jackMove: 'Movimentar paleteira',
    qr: 'Identificação do equipamento',
    account: 'Meu perfil',
    statement: 'Extrato da filial',
    audit: 'Detalhes da auditoria',
  };
  if (advancedTypes.includes(type))
    return <AdvancedDialog type={type} record={record} onClose={onClose} />;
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
  else if (result?.document)
    content = (
      <>
        <div className="notice green">
          <CheckCircle2 size={20} />
          <span>
            Documento <strong>{result.document.code}</strong> confirmado. Anexe os comprovantes
            abaixo.
          </span>
        </div>
        <DocumentDetails
          record={{ ...result.document, module: type === 'transfer' ? 'transfers' : 'dispatches' }}
        />
        <div className="form-footer">
          <Button onClick={onClose}>Concluir</Button>
        </div>
      </>
    );
  else if (entityFields[type])
    content = (
      <BasicForm
        fields={entityFields[type]}
        defaults={{
          active: true,
          returnDays: 7,
          minimum: 0,
          unit: 'UN',
          capacity: 2000,
          type: type === 'jacks' ? 'Manual' : 'Caminhão',
          condition: 'Bom',
          ...record,
          maintenanceDue: record?.maintenanceDue?.slice(0, 10),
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
  else if (type === 'dispatch' || type === 'transfer')
    content = <ShipmentForm transfer={type === 'transfer'} done={done} />;
  else if (type === 'return') content = <ReturnForm record={record} done={done} />;
  else if (type === 'compensation')
    content = (
      <BasicForm
        fields={[
          {
            key: 'counterpartyId',
            label: 'Filial com obrigações nos dois sentidos',
            required: true,
            options: (catalog?.branches || [])
              .filter((b: any) => b.id !== user.branchId)
              .map((b: any) => ({ value: b.id, label: `${b.code} — ${b.name}` })),
          },
          {
            key: 'palletTypeId',
            label: 'Tipo de palete',
            required: true,
            options: (catalog?.['pallet-types'] || []).map((p: any) => ({
              value: p.id,
              label: p.name,
            })),
          },
          {
            key: 'quantity',
            label: 'Quantidade a compensar em cada sentido',
            type: 'number',
            required: true,
            min: 1,
          },
          {
            key: 'note',
            label: 'Justificativa e autorização formal',
            type: 'textarea',
            required: true,
            full: true,
          },
        ]}
        onSubmit={async (d) => {
          await save('/compensations', d, 'POST', key.current);
          done();
        }}
        warning="A solicitação será submetida à aprovação. Os saldos brutos permanecem separados até a aprovação formal; não haverá movimentação física."
        submit="Solicitar compensação"
      />
    );
  else if (type === 'compensationApprove')
    content = (
      <BasicForm
        fields={[
          {
            key: 'approve',
            label: 'Decisão',
            options: [
              { value: 'true', label: 'Aprovar compensação' },
              { value: 'false', label: 'Rejeitar solicitação' },
            ],
          },
        ]}
        onSubmit={async (d) => {
          await save(
            `/compensations/${record.id}/approve`,
            { approve: d.approve === 'true' },
            'POST',
            key.current,
          );
          done();
        }}
        warning={`Compensação de ${record.quantity} paletes em cada sentido. ${record.note}. Os dois saldos serão verificados na mesma transação.`}
      />
    );
  else if (type === 'receive')
    content = (
      <BasicForm
        fields={[
          {
            key: 'source',
            label: 'Origem da confirmação / comprovante',
            required: true,
            full: true,
            hint: 'Ex.: confirmação por e-mail do conferente, comprovante anexado.',
          },
          { key: 'checker', label: 'Conferente responsável', required: true },
          ...record.items.map((i: any) => ({
            key: `item_${i.id}`,
            label: `Recebidos · ${i.palletType.name} (enviados: ${i.quantity})`,
            type: 'number',
            min: 0,
            max: i.quantity,
            required: true,
          })),
        ]}
        defaults={{
          checker: user.name,
          ...Object.fromEntries(record.items.map((i: any) => [`item_${i.id}`, i.quantity])),
        }}
        onSubmit={async (d) => {
          await save(
            `/transfers/${record.id}/receive`,
            {
              source: d.source,
              checker: d.checker,
              items: record.items.map((i: any) => ({
                itemId: i.id,
                received: Number(d[`item_${i.id}`]),
              })),
            },
            'POST',
            key.current,
          );
          done();
        }}
        warning="Quantidades faltantes ficarão em investigação. A confirmação nunca apaga os paletes divergentes."
        submit="Confirmar conferência"
      />
    );
  else if (type === 'returnReceive')
    content = (
      <BasicForm
        fields={[
          {
            key: 'source',
            label: 'Comprovação do recebimento físico',
            required: true,
            type: 'textarea',
            full: true,
          },
        ]}
        onSubmit={async (d) => {
          await save(`/returns/${record.id}/receive`, d, 'POST', key.current);
          done();
        }}
        warning="Confirme que as quantidades e as condições foram verificadas fisicamente. Esta operação abate a dívida e movimenta o estoque."
      />
    );
  else if (type === 'resolve')
    content = (
      <BasicForm
        fields={[
          {
            key: 'resolution',
            label: 'Resolução',
            options: [
              { value: 'CONFIRMED', label: 'Recebimento confirmado posteriormente' },
              { value: 'PHYSICAL_RETURN', label: 'Retorno físico à origem' },
              { value: 'LOSS', label: 'Extravio confirmado' },
              { value: 'CORRECTION', label: 'Correção autorizada: paletes não saíram da origem' },
            ],
          },
          {
            key: 'note',
            label: 'Justificativa e evidências da resolução',
            type: 'textarea',
            required: true,
            full: true,
          },
        ]}
        onSubmit={async (d) => {
          await save(`/discrepancies/${record.id}/resolve`, d, 'POST', key.current);
          done();
        }}
        warning={`${record.quantity} paletes serão tratados por esta resolução. A alteração será registrada no razão de estoque.`}
      />
    );
  else if (type === 'adjustment')
    content = (
      <BasicForm
        fields={[
          {
            key: 'kind',
            label: 'Tipo de solicitação',
            options: options(['INITIAL', 'INVENTORY', 'ADJUSTMENT']),
          },
          {
            key: 'palletTypeId',
            label: 'Tipo de palete',
            required: true,
            options: (catalog?.['pallet-types'] || []).map((p: any) => ({
              value: p.id,
              label: p.name,
            })),
          },
          {
            key: 'quantity',
            label: 'Quantidade do ajuste (+ ou −)',
            type: 'number',
            required: true,
            hint: 'No inventário, o sistema calcula pela quantidade contada.',
          },
          { key: 'counted', label: 'Quantidade contada no inventário', type: 'number', min: 0 },
          {
            key: 'reason',
            label: 'Justificativa (mínimo 10 caracteres)',
            type: 'textarea',
            required: true,
            full: true,
          },
        ]}
        defaults={{ kind: 'INITIAL', quantity: 0 }}
        onSubmit={async (d) => {
          await save('/adjustments', d, 'POST', key.current);
          done();
        }}
        warning="A solicitação só movimenta o estoque após aprovação. O inventário exige que o saldo não mude entre a contagem e a aprovação."
        submit="Enviar para aprovação"
      />
    );
  else if (type === 'approve')
    content = (
      <BasicForm
        fields={[
          {
            key: 'approve',
            label: 'Decisão',
            options: [
              { value: 'true', label: 'Aprovar movimentação' },
              { value: 'false', label: 'Rejeitar solicitação' },
            ],
          },
        ]}
        onSubmit={async (d) => {
          await save(
            `/adjustments/${record.id}/approve`,
            { approve: d.approve === 'true' },
            'POST',
            key.current,
          );
          done();
        }}
        warning={`Ajuste de ${record.quantity} paletes. Justificativa: ${record.reason}.`}
      />
    );
  else if (type === 'reverse')
    content = (
      <BasicForm
        fields={[
          {
            key: 'note',
            label: 'Justificativa do estorno',
            type: 'textarea',
            required: true,
            full: true,
          },
        ]}
        onSubmit={async (d) => {
          await save(`/operations/${record.id}/reverse`, d, 'POST', key.current);
          done();
        }}
        warning="Serão criadas movimentações inversas. O documento original e todo o histórico serão preservados."
        submit="Confirmar estorno"
      />
    );
  else if (type === 'collection') content = <CollectionForm done={done} />;
  else if (type === 'collectionHistory')
    content = (
      <BasicForm
        fields={[
          {
            key: 'status',
            label: 'Situação',
            options: options([
              'WAITING',
              'SENT',
              'AWAITING_RESPONSE',
              'EXPECTED',
              'IN_TRANSIT',
              'PARTIAL',
              'RESOLVED',
            ]),
          },
          { key: 'nextDate', label: 'Próxima cobrança', type: 'date' },
          { key: 'expectedDate', label: 'Previsão de devolução', type: 'date' },
          {
            key: 'note',
            label: 'Resposta recebida / acompanhamento',
            type: 'textarea',
            required: true,
            full: true,
          },
        ]}
        defaults={{ status: record.status }}
        onSubmit={async (d) => {
          await save(`/collections/${record.id}/history`, d);
          done();
        }}
      />
    );
  else if (type === 'collectionDetail')
    content = (
      <>
        <h3>{record.subject}</h3>
        <textarea className="collection-message" readOnly value={record.message} />
        <div className="button-row">
          <Button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(record.message);
                toast('Mensagem copiada.');
              } catch {
                toast('Selecione e copie o texto da mensagem.', true);
              }
            }}
          >
            <Copy size={16} />
            Copiar mensagem
          </Button>
          <a
            className="button secondary"
            href={`mailto:?subject=${encodeURIComponent(record.subject)}&body=${encodeURIComponent(record.message)}`}
          >
            <ExternalLink size={16} />
            Preparar e-mail
          </a>
          <a
            className="button secondary"
            href={`/api/reports/export?${query({ report: 'obligations', format: 'pdf', ids: record.obligationIds.join(',') })}`}
            target="_blank"
            rel="noreferrer"
          >
            <Download size={16} />
            Baixar extrato
          </a>
        </div>
        <h3>Histórico de cobranças</h3>
        <div className="timeline">
          {record.history?.map((h: any) => (
            <div key={h.id}>
              <i />
              <span>
                <strong>{labels[h.status] || h.status}</strong>
                <p>{h.note}</p>
                <small>{date(h.createdAt)}</small>
              </span>
            </div>
          ))}
        </div>
        <DocumentDetails record={{ ...record, module: 'collections' }} />
      </>
    );
  else if (type === 'detail') content = <DocumentDetails record={record} />;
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
  else if (type === 'jackMove')
    content = (
      <BasicForm
        fields={[
          {
            key: 'kind',
            label: 'Movimentação',
            options: options([
              'WITHDRAW',
              'RETURN',
              'RETURN_DAMAGED',
              'MAINTENANCE',
              ...(can(user, 'jacks', 'approve') ? ['RELEASE', 'TRANSFER', 'RETIRE'] : []),
            ]),
          },
          {key:'driverId',label:'Motorista na retirada (quando aplicável)'},
          {key:'dueAt',label:'Prazo para devolução na retirada',type:'date'},
          {key:'condition',label:'Condição física observada'},
          { key: 'responsible', label: 'Responsável pelo equipamento', required: true },
          { key: 'location', label: 'Localização / setor', required: true },
          {
            key: 'destinationId',
            label: 'Filial (somente transferência)',
            options: [
              { value: '', label: 'Selecione se necessário' },
              ...(catalog?.branches || [])
                .filter((b: any) => b.id !== user.branchId)
                .map((b: any) => ({ value: b.id, label: `${b.code} — ${b.name}` })),
            ],
          },
          { key: 'wheels', label: 'Rodas em boas condições', type: 'checkbox' },
          { key: 'forks', label: 'Garfos em boas condições', type: 'checkbox' },
          { key: 'hydraulics', label: 'Sistema hidráulico em boas condições', type: 'checkbox' },
          { key: 'clean', label: 'Limpeza e identificação verificadas', type: 'checkbox' },
          {
            key: 'notes',
            label: 'Ocorrências / manutenção / avarias',
            type: 'textarea',
            full: true,
          },
        ]}
        defaults={{
          responsible: record.responsible || user.name,
          location: record.location,
          kind: record.status === 'IN_USE' ? 'RETURN' : 'WITHDRAW',
          wheels: true,
          forks: true,
          hydraulics: true,
          clean: true,
        }}
        onSubmit={async (d) => {
          const { wheels, forks, hydraulics, clean, ...data } = d;
          await save(
            `/jacks/${record.id}/movement`,
            {
              ...data,
              driverId:data.driverId||undefined,
              destinationId: data.destinationId || undefined,
              checklist: { wheels, forks, hydraulics, clean },
            },
            'POST',
            key.current,
          );
          done();
        }}
      />
    );
  else if (type === 'qr')
    content = (
      <div className="qr-card">
        <img src={`/api/jacks/${record.id}/qr`} alt={`QR Code da paleteira ${record.code}`} />
        <h3>{record.code}</h3>
        <p>O acesso pelo QR Code exige autenticação e permissão.</p>
        <a
          className="button secondary"
          href={`/api/jacks/${record.id}/qr`}
          download={`paleteira-${record.code}.svg`}
        >
          <Download size={16} />
          Baixar QR Code
        </a>
      </div>
    );
  else if (type === 'account')
    content = (
      <>
        <div className="notice">
          <ShieldCheck size={18} />
          <span>
            <strong>{user.name}</strong>
            <br />
            {user.email} · {roleNames[user.role]}
            <br />
            Filial {user.branch.code}
          </span>
        </div>
        <h3>Alterar senha</h3>
        <PasswordForm />
      </>
    );
  else if (type === 'statement') {
    let receivable = 0,
      payable = 0;
    content = (
      <>
        <div className="statement-cards">
          <div>
            <small>A receber</small>
            <strong>{number(record.receivable)}</strong>
          </div>
          <div>
            <small>A devolver</small>
            <strong>{number(record.payable)}</strong>
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Data</th>
                <th>Operação</th>
                <th>Documento / RPS</th>
                <th>Direção</th>
                <th>Entrada</th>
                <th>Baixa</th>
                <th>Saldo</th>
              </tr>
            </thead>
            <tbody>
              {record.statement.map((m: any) => {
                if (m.direction === 'RECEIVABLE') receivable += m.confirmedDelta - m.settledDelta;
                else payable += m.confirmedDelta - m.settledDelta;
                return (
                  <tr key={m.id}>
                    <td>{date(m.effectiveAt || m.createdAt)}</td>
                    <td>{m.kind}</td>
                    <td>
                      {m.sourceDocumentId ? (
                        <button
                          className="text-button"
                          onClick={() =>
                            open('detail', { id: m.sourceDocumentId, module: m.sourceModule })
                          }
                        >
                          {m.document || m.rps}
                        </button>
                      ) : (
                        m.document || m.rps || 'Implantação'
                      )}
                    </td>
                    <td>{m.direction === 'RECEIVABLE' ? 'A receber' : 'A devolver'}</td>
                    <td>{m.confirmedDelta}</td>
                    <td>{m.settledDelta}</td>
                    <td className="strong">
                      {m.direction === 'RECEIVABLE' ? receivable : payable}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!record.statement.length && <Empty />}
        </div>
      </>
    );
  } else if (type === 'audit')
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
