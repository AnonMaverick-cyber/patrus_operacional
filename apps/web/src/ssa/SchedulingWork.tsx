import { useState, type FormEvent } from 'react';
import { usePortal } from '../App';
import { save } from '../api';
import { Button, Field } from '../ui';
import { OperationalAttachments } from './OperationalAttachments';
import { Result, stamp, useRead, useWrite } from './common';

const labels = {
  claim: 'Assumir tratativa', release: 'Liberar', transfer: 'Transferir',
  status: 'Alterar status', clear: 'Limpar status', comment: 'Adicionar observação',
};
type Action = keyof typeof labels;
const events: Record<Action, string> = {
  claim: 'Tratativa assumida', release: 'Tratativa liberada', transfer: 'Tratativa transferida',
  status: 'Status alterado', clear: 'Status limpo', comment: 'Observação',
};
type Snapshot = { ownerName: string | null; ownerId: string | null; status: string | null; statusLabel?: string; reason: string | null };
type Event = {
  version: number; createdAt: string; actorName: string; action: Action;
  previous: Snapshot; current: Snapshot; note: string | null;
};
type Work = Snapshot & {
  version: number; eligible: boolean; actions: Record<Action, boolean>;
  statusOptions: {key:string; label:string; justification:boolean}[]; reasons: string[]; history: Event[]; nextBefore: number | null;
};
type Props = { documentId: string; onChanged?: () => void };

function statusText(work: Snapshot) {
  const label = work.statusLabel || work.status || 'Sem status';
  return work.reason ? label + ' · ' + work.reason : label;
}

function WorkForm({ action, work, busy, submit, close }: {
  action: Action; work: Work; busy: boolean; submit: (values: Record<string, unknown>) => void; close: () => void;
}) {
  const [status, setStatus] = useState(work.statusOptions.some(s => s.key === work.status) ? work.status! : '');
  const [search, setSearch] = useState('');
  const people = useRead<{rows: {id: string; name: string}[]}>('assignees?q=' + encodeURIComponent(search), action === 'transfer', 0);
  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submit(Object.fromEntries(new FormData(event.currentTarget)));
  }
  return <form className="ssa-form" onSubmit={confirm}>
    {action === 'status' && <>
      <Field label="Novo status"><select name="status" required value={status} onChange={e => setStatus(e.target.value)}>
        <option value="">Selecione o status</option>
        {work.statusOptions.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
      </select></Field>
      {work.statusOptions.find(s => s.key === status)?.justification && <Field label="Justificativa">
        <textarea name="note" maxLength={2000} required rows={3}/>
      </Field>}
      {status === 'Não localizado' && <Field label="Motivo"><select name="reason" defaultValue={work.reason || ''} required>
        <option value="">Selecione o motivo</option>
        {work.reasons.map(item => <option key={item}>{item}</option>)}
      </select></Field>}
    </>}
    {action === 'transfer' && <>
      <Field label="Buscar operador da filial"><input value={search} maxLength={100} onChange={e => setSearch(e.target.value)}/></Field>
      <Result q={people}>{() => <Field label="Novo responsável"><select name="targetId" defaultValue="" required>
        <option value="">Selecione o operador</option>
        {people.data?.rows.filter(person => person.id !== work.ownerId).map(person =>
          <option key={person.id} value={person.id}>{person.name}</option>)}
      </select></Field>}</Result>
    </>}
    {(action === 'comment' || action === 'transfer') && <Field label={action === 'comment' ? 'Observação' : 'Motivo da transferência'}>
      <textarea name="note" maxLength={2000} required rows={3}/>
    </Field>}
    {action === 'clear' && <p>Limpar o status “{statusText(work)}” deste documento?</p>}
    {action === 'release' && <p>Liberar sua responsabilidade por este documento?</p>}
    <div className="ssa-actions">
      <Button type="submit" busy={busy} disabled={action === 'transfer' && !people.data?.rows.some(p => p.id !== work.ownerId)}>Confirmar</Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={close}>Cancelar</Button>
    </div>
  </form>;
}

function WorkPanel({ documentId, onChanged }: Props) {
  const [cursors, setCursors] = useState<number[]>([]);
  const [edit, setEdit] = useState<{action: Action; version: number} | null>(null);
  const [showAttachments, setShowAttachments] = useState(false);
  const before = cursors.at(-1);
  const path = 'scheduling-work/' + encodeURIComponent(documentId);
  const q = useRead<Work>(path + (before ? '?before=' + before : ''));
  const { busy, run } = useWrite();
  function change(action: Action, version: number, fields: Record<string, unknown> = {}) {
    void run(async () => {
      try {
        await save('/ssa/' + path, { action, version, ...fields });
      } catch (error) {
        await q.refetch();
        throw error;
      }
      setEdit(null);
      setCursors([]);
      onChanged?.();
    }, 'Tratativa atualizada.');
  }
  return <section className="panel ssa-block" aria-label="Tratativa do documento">
    <h2>Tratativa do documento</h2>
    <Result q={q}>{(work: Work) => <>
      <p><strong>Responsável</strong> {work.ownerName || 'Sem responsável'} · <strong>Status</strong> {statusText(work)}</p>
      <div className="ssa-actions">{(Object.keys(labels) as Action[]).filter(action => work.actions[action]).map(action =>
        <Button key={action} type="button" variant={action === 'claim' ? '' : 'secondary'} disabled={busy}
          onClick={() => action === 'claim' ? change(action, work.version) : setEdit({ action, version: work.version })}>
          {labels[action]}
        </Button>)}</div>
      {edit && (edit.version === work.version && work.actions[edit.action]
        ? <WorkForm key={edit.action} action={edit.action} work={work} busy={busy} close={() => setEdit(null)}
            submit={fields => change(edit.action, edit.version, fields)}/>
        : <p role="status">A tratativa mudou. Confira o responsável e o status antes de selecionar a ação novamente.</p>)}
      <h3>Histórico da tratativa</h3>
      {work.history.length ? <ol>{work.history.map(event => <li key={event.version}>
        <strong>{events[event.action]}</strong> · {event.actorName} · <time dateTime={event.createdAt}>{stamp(event.createdAt)}</time>
        {['claim', 'transfer', 'release'].includes(event.action) && <div>{event.previous.ownerName || 'Sem responsável'} → {event.current.ownerName || 'Sem responsável'}</div>}
        {['status', 'clear'].includes(event.action) && <div>{statusText(event.previous)} → {statusText(event.current)}</div>}
        {event.note && <div style={{whiteSpace:'pre-wrap', overflowWrap:'anywhere'}}>{event.note}</div>}
      </li>)}</ol> : <p>Nenhuma ação registrada.</p>}
      <div className="ssa-actions">
        {before && <Button type="button" variant="ghost" onClick={() => setCursors(values => values.slice(0,-1))}>Mais recentes</Button>}
        {work.nextBefore !== null && <Button type="button" variant="ghost" onClick={() => setCursors([...cursors, work.nextBefore!])}>Mais antigas</Button>}
      </div>
      <details onToggle={e => setShowAttachments(e.currentTarget.open)}>
        <summary>Anexos do documento</summary>
        {showAttachments && <OperationalAttachments kind="document" id={documentId}/>}
      </details>
    </>}</Result>
  </section>;
}

export function SchedulingWork(props: Props) {
  const { user } = usePortal();
  return <WorkPanel key={[user.branchId, user.id, props.documentId].join('/')} {...props}/>;
}
