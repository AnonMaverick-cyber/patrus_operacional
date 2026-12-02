import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ClipboardList, RefreshCw } from 'lucide-react';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import { usePortal } from '../App';
import { can, number, save } from '../api';
import { Button, Field, Modal, useFeedback } from '../ui';
import { Head, Pager, Result, dayLabel, root, useRead, useWrite, type Row } from './common';
import './priority-board.css';
import './document-workspace.css';

const columns=[['none','Não tratado'],['analysis','Em análise'],['awaiting_unloading','Aguardando descarga'],['awaiting_branch','Aguardando outra filial'],['active','Em tratamento'],['resolved','Resolvido']] as const;
const treatmentLabels:Record<string,string>={analysis:'Em análise',awaiting_unloading:'Aguardando descarga',awaiting_branch:'Aguardando outra filial',awaiting_appointment:'Aguardando agendamento',awaiting_client:'Aguardando cliente',awaiting_resolution:'Aguardando solução',action_taken:'Em tratamento',resolved:'Resolvido'};

function BoardColumn({status,label,query,selected,onSelect,onTreat,names}:{status:string;label:string;query:URLSearchParams;selected:Record<string,Row>;onSelect:(row:Row,checked:boolean)=>void;onTreat:(row:Row)=>void;names:Map<string,string>}){
 const {user}=usePortal(),[page,setPage]=useState(1),params=new URLSearchParams(query);
 params.set('treatment',status);params.set('page',String(page));params.set('pageSize','40');
 const q=useRead('documents?'+params);
 return <section className={'priority-board-column '+status} aria-label={label}>
   <header><h2>{label}</h2><span>{q.data?number(q.data.total):'…'}</span></header>
   <Result q={q}>{d=><><div className="priority-board-cards">{d.items.map((row:Row)=><article className="priority-board-card panel" key={row.id}>
     <div className="priority-card-title"><span className={'ct-priority '+row.priority}>{row.priority}</span><Link to={root+'documentos/'+row.id}>{row.type} {row.number}</Link>{can(user,'operational','treat')&&<input type="checkbox" aria-label={'Selecionar documento '+row.number} checked={!!selected[row.id]} onChange={e=>onSelect(row,e.target.checked)}/>}</div>
     <p>{row.customer||row.recipient||'Destinatário não informado'}</p>
     <dl><div><dt>Viagem</dt><dd>{row.trip?<Link to={root+'viagens/'+encodeURIComponent(row.trip)}>{row.trip}</Link>:'Não identificada'}</dd></div><div><dt>Volumes</dt><dd>{number(row.volumes)}</dd></div><div><dt>Prazo</dt><dd>{dayLabel(row.due)} · {row.deadlineStatus}</dd></div><div><dt>Responsável</dt><dd>{row.assigneeId?names.get(row.assigneeId)||'Responsável atribuído':'Sem responsável'}</dd></div></dl>
     <p className="priority-card-reason">{[row.priorityReason,row.customerRuleReason,row.hourlyCriticality,row.occurrence].filter(Boolean).join(' · ')||row.deadlineStatus}</p>
     <small>{row.localStatus||row.status} · {row.branch||'Filial não informada'}</small>
     {can(user,'operational','treat')&&<Button variant="ghost" onClick={()=>onTreat(row)}>Registrar tratamento</Button>}
   </article>)}{!d.items.length&&<p className="priority-board-empty">Nenhum documento nesta etapa e nos filtros atuais.</p>}</div><Pager page={page} total={d.total} size={d.pageSize} set={setPage}/></>}</Result>
 </section>;
}

export function PriorityBoard(){
 const client=useQueryClient(),refreshing=useIsFetching({queryKey:['ssa']})>0;
 const [searchParams]=useSearchParams();
 const {user}=usePortal(),{toast}=useFeedback(),{run,busy}=useWrite(),[scope,setScope]=useState(searchParams.get('filter')==='open'?'open':'critical'),[priority,setPriority]=useState(searchParams.get('priority')||''),[search,setSearch]=useState(searchParams.get('q')||''),[term,setTerm]=useState(searchParams.get('q')||''),[selected,setSelected]=useState<Record<string,Row>>({}),[editing,setEditing]=useState<Row[]|null>(null),[people,setPeople]=useState('');
 const [stage,setStage]=useState('');
 const writable=can(user,'operational','treat'),assignable=can(user,'operational','approve');
 const assignees=useRead('assignees?q='+encodeURIComponent(people),assignable&&writable);
 const names=new Map<string,string>([[user.id,user.name],...(assignees.data?.rows||[]).map((person:Row)=>[person.id,person.name] as [string,string])]);
 useEffect(()=>{const timer=setTimeout(()=>setTerm(search.trim()),250);return()=>clearTimeout(timer);},[search]);
 useEffect(()=>{setScope(searchParams.get('filter')==='open'?'open':'critical');setPriority(searchParams.get('priority')||'');setSearch(searchParams.get('q')||'');},[searchParams]);
 useEffect(()=>setSelected({}),[scope,priority,term,stage,user.branchId]);
 const query=new URLSearchParams({filter:scope});if(priority)query.set('priority',priority);if(term)query.set('q',term);
 const choose=(row:Row,checked:boolean)=>setSelected(current=>{const next={...current};if(checked){if(Object.keys(next).length>=500){toast('Selecione no máximo 500 documentos por tratamento.',true);return current;}next[row.id]=row;}else delete next[row.id];return next;});
 return <div className="document-workspace"><Head title="Quadro de tratamentos" sub="Prioridades calculadas a partir da base e dos eventos locais; cada mudança gera um registro auditável."><Link className="btn secondary" to={root+'prioridades'}>Consultar documentos por prioridade</Link><Button variant="secondary" busy={refreshing} onClick={()=>void client.invalidateQueries({queryKey:['ssa']})}><RefreshCw size={16}/>Atualizar quadro</Button></Head>
   <section className="panel priority-board-filters"><Field label="População do quadro"><select value={scope} onChange={e=>setScope(e.target.value)}><option value="critical">Documentos críticos (P0 e P1)</option><option value="open">Todos os documentos em aberto</option></select></Field><Field label="Prioridade"><select value={priority} onChange={e=>setPriority(e.target.value)}><option value="">Todas da população</option>{['P0','P1','P2','P3','P4'].map(p=><option key={p}>{p}</option>)}</select></Field><Field label="Etapa exibida"><select value={stage} onChange={e=>setStage(e.target.value)}><option value="">Todas as etapas</option>{columns.map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></Field><Field label="Buscar documentos"><input value={search} maxLength={150} onChange={e=>setSearch(e.target.value)} placeholder="Documento, nota fiscal, cliente ou viagem"/></Field>{writable&&<Button disabled={!Object.keys(selected).length} onClick={()=>setEditing(Object.values(selected))}><ClipboardList size={16}/>Tratar {number(Object.keys(selected).length)} selecionados</Button>}</section>
   <div className={'priority-board'+(stage?' focused-stage':'')}>{columns.filter(([key])=>!stage||stage===key).map(([status,label])=><BoardColumn key={status+query} status={status} label={label} query={query} selected={selected} onSelect={choose} onTreat={row=>setEditing([row])} names={names}/>)}</div>
   {editing&&<Modal title={editing.length===1?'Tratar documento '+editing[0].number:'Tratamento coletivo de '+editing.length+' documentos'} onClose={()=>setEditing(null)} wide><p>Este registro será vinculado aos documentos selecionados. A prioridade da fonte permanece preservada.</p><form className="ssa-form" onSubmit={event=>{event.preventDefault();const form=new FormData(event.currentTarget);const due=String(form.get('dueAt')||'');void run(async()=>{await save('/ssa/treatments',{documents:editing.map(row=>row.id),status:form.get('status'),note:form.get('note'),nextAction:form.get('nextAction'),assigneeId:form.get('assigneeId'),...(due?{dueAt:new Date(due+'-03:00').toISOString()}:{})});setEditing(null);setSelected({});},'Tratamento registrado.');}}>
     <Field label="Etapa do tratamento"><select name="status" defaultValue={editing.length===1?editing[0].treatment||'analysis':'analysis'}>{Object.entries(treatmentLabels).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></Field>
     {assignable&&<Field label="Buscar responsável"><input value={people} maxLength={100} onChange={e=>setPeople(e.target.value)}/></Field>}
     <Field label="Responsável pelo tratamento"><select name="assigneeId" defaultValue={editing.length===1&&names.has(editing[0].assigneeId)?editing[0].assigneeId:user.id}><option value={user.id}>{user.name}</option>{assignable&&(assignees.data?.rows||[]).filter((person:Row)=>person.id!==user.id).map((person:Row)=><option key={person.id} value={person.id}>{person.name}</option>)}</select></Field>
     <Field label="Prazo do tratamento (Salvador)"><input name="dueAt" type="datetime-local"/></Field><Field label="Providência e justificativa"><textarea name="note" required minLength={3} maxLength={2000}/></Field><Field label="Próxima ação"><input name="nextAction" maxLength={2000}/></Field><Button busy={busy}>Confirmar tratamento</Button>
   </form></Modal>}
 </div>;
}

