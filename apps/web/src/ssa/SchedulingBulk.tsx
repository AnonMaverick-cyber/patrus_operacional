import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { usePortal } from '../App';
import { can, save } from '../api';
import { Button, Field } from '../ui';
import { Head, Pager, Result, useRead } from './common';

const labels = {status:'Alterar status', clear:'Limpar status', priority:'Alterar prioridade',
  complete:'Concluir', reopen:'Reabrir', support:'Solicitar apoio', restore:'Restaurar status limpo'};
type Action = keyof typeof labels;
type Document = {id:string; number:string|null; version:number};
type Item = Document & {issue:string|null; outcome?:string};
type Preview = {command:Record<string,string>; previewId:string; total:number; eligible:number; items:Item[]};
type Report = {total:number; applied:number; failed:number; items:Item[]};
type Queue = {items:Document[]; total:number; pageSize:number};
const reasons = ['Volume não localizado','Documento não localizado','Divergência de identificação','Outro'];

function ItemList({items}:{items:Item[]}) {
  const [page,setPage] = useState(1);
  return <><table><thead><tr><th>Documento</th><th>Versão</th><th>Situação</th></tr></thead>
    <tbody>{items.slice((page-1)*25,page*25).map(item => <tr key={item.id}>
      <td>{item.number || item.id}</td><td>{item.version}</td>
      <td>{item.issue || (item.outcome === 'applied' ? 'Aplicada' : 'Elegível')}</td>
    </tr>)}</tbody></table>
    {items.length > 25 && <Pager page={page} total={items.length} size={25} set={setPage}/>}</>;
}

function Panel({filters,admin}:{filters:string;admin:boolean}) {
  const [page,setPage] = useState(1);
  const [selected,setSelected] = useState(new Map<string,number>());
  const [scope,setScope] = useState('selected');
  const [action,setAction] = useState<Action>('status');
  const [status,setStatus] = useState('');
  const [preview,setPreview] = useState<Preview|null>(null);
  const [result,setResult] = useState<Report|null>(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const params = new URLSearchParams(filters);
  params.set('page',String(page));
  const queue = useRead<Queue>('scheduling-queue?'+params);
  const statuses = useRead<{key:string;label:string;active:boolean}[]>('scheduling-status',action==='status');
  const people = useRead<{rows:{id:string;name:string}[]}>('assignees',action==='support');
  async function prepare(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    if (!fields.note) delete fields.note;
    const query = Object.fromEntries(params);
    const filterValues = {...query} as Record<string,string|string[]>;
    for (const key of ['sourceUser','excludeSourceUser']) if (params.has(key)) filterValues[key]=params.getAll(key);
    const target = scope === 'selected' ? {kind:scope,items:[...selected].map(([id,version])=>({id,version}))} :
      {kind:scope,filters:filterValues};
    setBusy(true); setError(''); setResult(null);
    try { setPreview(await save('/ssa/scheduling-bulk/preview',{scope:target,command:{action,...fields}})); }
    catch(e) { setError(e instanceof Error ? e.message : 'Falha ao gerar prévia.'); }
    finally { setBusy(false); }
  }
  async function confirm() {
    if (!preview || busy) return;
    setBusy(true); setError('');
    try {
      setResult(await save('/ssa/scheduling-bulk/confirm',{previewId:preview.previewId}));
      setPreview(null); setSelected(new Map()); void queue.refetch();
    } catch(e) { setError(e instanceof Error ? e.message : 'Falha ao confirmar.'); }
    finally { setBusy(false); }
  }
  return <section className="panel ssa-block">
    <Head title="Ações em massa"/>
    {error && <p role="alert">{error}</p>}
    {result && <section aria-label="Resultado"><p role="status">{result.applied} de {result.total} aplicadas. {result.failed} sem alteração.</p>
      <ItemList items={result.items}/></section>}
    <fieldset hidden={!!preview} disabled={busy}>
      <Field label="Escopo"><select value={scope} onChange={e=>setScope(e.target.value)}>
        <option value="selected">Selecionados ({selected.size})</option><option value="filtered">Todos os documentos filtrados</option>
      </select></Field>
      <Result q={queue}>{(data:Queue)=><>
        {scope==='selected' && <ul>{data.items.map(doc=><li key={doc.id}><label>
          <input type="checkbox" checked={selected.has(doc.id)} onChange={e=>{
            const next = new Map(selected);
            if(e.target.checked) next.set(doc.id,doc.version); else next.delete(doc.id);
            setSelected(next);
          }}/> {doc.number || doc.id} · versão {doc.version}</label></li>)}</ul>}
        <Pager page={page} total={data.total} size={data.pageSize} set={setPage}/>
      </>}</Result>
      <form onSubmit={prepare}><Field label="Ação"><select value={action} onChange={e=>setAction(e.target.value as Action)}>
        {Object.entries(labels).filter(([key])=>key!=='restore'||admin).map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></Field>
      {action==='status' && <><Field label="Novo status"><select name="status" required value={status} onChange={e=>setStatus(e.target.value)}>
        <option value="">Selecione</option>{statuses.data?.filter(s=>s.active).map(s=><option key={s.key} value={s.key}>{s.label}</option>)}
      </select></Field>{status==='Não localizado' && <Field label="Motivo"><select name="reason">{reasons.map(r=><option key={r}>{r}</option>)}</select></Field>}</>}
      {action==='priority' && <Field label="Prioridade"><select name="priority" required defaultValue=""><option value="">Selecione</option>
        {['Baixa','Normal','Alta','Crítica'].map(p=><option key={p}>{p}</option>)}</select></Field>}
      {action==='support' && <Field label="Solicitar apoio a"><select name="targetId" required defaultValue=""><option value="">Selecione</option>
        {people.data?.rows.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}
      {['status','support','complete','reopen'].includes(action) && <Field label={action==='support'?'Pedido de apoio':'Justificativa'}>
        <textarea name="note" maxLength={2000} required={action==='support'}/></Field>}
      <Button type="submit" busy={busy} disabled={scope==='selected' && !selected.size}>Gerar prévia</Button>
    </form></fieldset>
    {preview && <section aria-label="Prévia da ação">
      <h2>{labels[action]}</h2>
      <p>{[preview.command.status,preview.command.reason,preview.command.priority,
        people.data?.rows.find(p=>p.id===preview.command.targetId)?.name,preview.command.note].filter(Boolean).join(" · ")}</p><p>{preview.eligible} elegíveis de {preview.total} documentos {scope==='selected'?'selecionados':'filtrados'}.</p>
      <ItemList items={preview.items}/>
      <Button busy={busy} disabled={!preview.eligible} onClick={()=>void confirm()}>Confirmar em {preview.eligible} documentos</Button>
      <Button variant="ghost" disabled={busy} onClick={()=>setPreview(null)}>Voltar</Button>
    </section>}
  </section>;
}

export function SchedulingBulk() {
  const {user} = usePortal();
  const [params,setParams] = useSearchParams();
  const filters = new URLSearchParams(params);
  filters.delete('page');
  if (!can(user,'operational','treat') || !can(user,'operational','approve')) return <p>Acesso restrito à supervisão.</p>;
  return <><form className="ssa-toolbar" onSubmit={e=>{
    e.preventDefault();
    const next = new URLSearchParams(filters);
    const q = String(new FormData(e.currentTarget).get('q') || '').trim();
    if(q) next.set('q',q); else next.delete('q');
    setParams(next);
  }}><Field label="Filtrar documentos"><input key={filters.get('q')} name="q" maxLength={250} defaultValue={filters.get('q')||''}/></Field>
    <Button type="submit">Buscar</Button></form>
    <Panel key={[user.id,user.branchId,filters.toString()].join('/')} filters={filters.toString()} admin={['ADMIN','SUPERADMIN'].includes(user.role)}/></>;
}
