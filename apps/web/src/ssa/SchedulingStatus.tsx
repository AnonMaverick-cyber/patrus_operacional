import { useState, type FormEvent } from 'react';
import { usePortal } from '../App';
import { can, save } from '../api';
import { Button, Field } from '../ui';
import { Head, Result, stamp, useRead, useWrite } from './common';

type Status = {
  key:string; label:string; active:boolean; terminal:boolean; initial:boolean; justification:boolean;
  position:number; color:string; origins:string[]; revision:number;
};
const flags = {active:'Ativo', terminal:'Terminal', initial:'Permitido como primeiro status', justification:'Exige justificativa'};

function Editor({entry, catalog, close}:{entry?:Status; catalog:Status[]; close:()=>void}) {
  const {busy,run} = useWrite();
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const values = {...Object.fromEntries(data), key:entry?.key, revision:entry?.revision ?? 0,
      position:Number(data.get('position')), origins:data.getAll('origins'),
      ...Object.fromEntries(Object.keys(flags).map(key => [key,data.has(key)]))};
    void run(async () => { await save('/ssa/scheduling-status',values); close(); },'Status salvo.');
  }
  return <form className="panel ssa-block" onSubmit={submit}>
    <h2>{entry ? 'Editar '+entry.label : 'Novo status'}</h2>
    <Field label="Rótulo"><input name="label" required maxLength={100} defaultValue={entry?.label}/></Field>
    <Field label="Ordem"><input name="position" type="number" min="0" max="100000" required defaultValue={entry?.position ?? 0}/></Field>
    <Field label="Cor"><input name="color" type="color" defaultValue={entry?.color ?? '#52647a'}/></Field>
    {(Object.keys(flags) as (keyof typeof flags)[]).map(key => <label key={key}>
      <input type="checkbox" name={key} defaultChecked={entry ? entry[key] : key==='active' || key==='initial'}/> {flags[key]}
    </label>)}
    <fieldset><legend>Origens permitidas</legend><p>Deixe em branco para aceitar qualquer status anterior.</p>
      {catalog.filter(s=>s.key!==entry?.key).map(s=><label key={s.key}>
        <input type="checkbox" name="origins" value={s.key} defaultChecked={entry?.origins.includes(s.key)}/> {s.label}
      </label>)}</fieldset>
    <Button busy={busy}>Salvar</Button> <Button type="button" variant="ghost" disabled={busy} onClick={close}>Cancelar</Button>
  </form>;
}

type Revision = {createdAt:string; after:Status & {actorName:string}};
function History({entry,catalog}:{entry:Status;catalog:Status[]}) {
  const [pages,setPages] = useState<number[]>([]);
  const before = pages.at(-1);
  const q = useRead<Revision[]>('scheduling-status/'+encodeURIComponent(entry.key)+'/history'+(before?'?before='+before:''));
  return <section className="panel ssa-block"><h2>Histórico de {entry.label}</h2>
    <Result q={q}>{(rows:Revision[]) => <>
      {rows.length ? <ol>{rows.slice(0,25).map(({createdAt,after:s})=><li key={s.revision}>
        <strong>{s.label}</strong> · {s.actorName} · {stamp(createdAt)} · Revisão {s.revision}
        <div>{s.active?'Ativo':'Inativo'} · {s.terminal?'Terminal':'Em andamento'} · Ordem {s.position} · Cor {s.color}</div>
        <div>{s.initial?'Permite início':'Exige status anterior'} · {s.justification?'Exige justificativa':'Justificativa opcional'}</div>
        <div>Origens: {s.origins.map(k=>catalog.find(item=>item.key===k)?.label ?? k).join(', ') || 'Todas'}</div>
      </li>)}</ol> : <p>Nenhuma alteração registrada.</p>}
      {!!pages.length && <Button onClick={()=>setPages(p=>p.slice(0,-1))}>Mais recentes</Button>}
      {rows.length>25 && <Button onClick={()=>setPages(p=>[...p,rows[24].after.revision])}>Mais antigas</Button>}
    </>}</Result>
  </section>;
}

function Catalog({editable}:{editable:boolean}) {
  const q = useRead<Status[]>('scheduling-status');
  const [editing,setEditing] = useState<Status | 'new'>();
  const [history,setHistory] = useState<Status>();
  return <>
    <Head title="Status de agendamento">{editable && <Button onClick={()=>setEditing('new')}>Criar status</Button>}</Head>
    <Result q={q}>{(catalog:Status[]) => <>
      <section className="panel ssa-block"><ul>{catalog.map(s=><li key={s.key}>
        <span style={{borderLeft:'4px solid '+s.color,paddingLeft:8}}>{s.label}</span> · {s.active?'Ativo':'Inativo'}{s.terminal?' · Terminal':''}
        <div className="ssa-actions">
          {editable && <Button variant="secondary" onClick={()=>setEditing(s)}>Editar {s.label}</Button>}
          <Button variant="ghost" onClick={()=>setHistory(s)}>Histórico de {s.label}</Button>
        </div>
      </li>)}</ul></section>
      {editable && editing && <Editor key={editing==='new'?'new':editing.key} entry={editing==='new'?undefined:editing} catalog={catalog} close={()=>setEditing(undefined)}/>}
      {history && <History key={history.key} entry={history} catalog={catalog}/>}
    </>}</Result>
  </>;
}
export function SchedulingStatus() {
  const {user} = usePortal();
  return <Catalog key={user.id+'/'+user.branchId} editable={can(user,'settings','edit')}/>;
}
