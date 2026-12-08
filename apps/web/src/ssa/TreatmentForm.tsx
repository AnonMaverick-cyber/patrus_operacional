import {useState} from 'react';
import {usePortal} from '../App';
import {can,save} from '../api';
import {Button,Field} from '../ui';
import {useRead,useWrite,type Row} from './common';

export const treatmentLabels:Record<string,string>={analysis:'Em análise',awaiting_unloading:'Aguardando descarga',awaiting_branch:'Aguardando outra filial',awaiting_appointment:'Aguardando agendamento',awaiting_client:'Aguardando cliente',awaiting_resolution:'Aguardando solução',action_taken:'Em tratamento',resolved:'Resolvido'};
export function TreatmentForm({editing,onSaved}:{editing:Row[];onSaved:()=>void}){
 const {user}=usePortal(),{run,busy}=useWrite();
 const [people,setPeople]=useState('');
 const assignable=can(user,'operational','approve');
 const assignees=useRead('assignees?q='+encodeURIComponent(people),assignable);
 const current=editing.length===1?editing[0]:undefined;
 const latest=current?.latestTreatment;
 const options:Row[]=assignees.data?.rows||[];
 const [owner,setOwner]=useState<string>(latest?.assigneeId||(assignable&&current?.assigneeId)||user.id);
 const [ownerName,setOwnerName]=useState<string>(latest?.assignee||(owner===user.id?user.name:'Responsável atual'));
 const dueLocal=latest?.dueAt?new Date(new Date(latest.dueAt).getTime()-3*3600000).toISOString().slice(0,16):'';

 return <form className="ssa-form" onSubmit={event=>{event.preventDefault();const form=new FormData(event.currentTarget);const due=String(form.get('dueAt')||'');void run(async()=>{await save('/ssa/treatments',{documents:editing.map(row=>row.id),status:form.get('status'),note:form.get('note'),nextAction:form.get('nextAction'),assigneeId:owner,...(current&&'latestTreatment' in current?{previousTreatmentId:latest?.id??null}:{}),...(due?{dueAt:new Date(due+'-03:00').toISOString()}:{})});onSaved();},'Tratamento registrado.');}}>
     <Field label="Etapa do tratamento"><select name="status" defaultValue={editing.length===1?editing[0].treatment||'analysis':'analysis'}>{Object.entries(treatmentLabels).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></Field>
     {assignable&&<Field label="Buscar responsável"><input value={people} maxLength={100} onChange={e=>setPeople(e.target.value)}/></Field>}
     <Field label="Responsável pelo tratamento"><select name="assigneeId" value={owner} onChange={e=>{setOwner(e.target.value);setOwnerName(e.target.selectedOptions[0].text);}}><option value={user.id}>{user.name}</option>{owner!==user.id&&(!assignable||!options.some(person=>person.id===owner))&&<option value={owner}>{ownerName}</option>}{assignable&&options.filter((person:Row)=>person.id!==user.id).map((person:Row)=><option key={person.id} value={person.id}>{person.name}</option>)}</select></Field>
     <Field label="Prazo do tratamento (Salvador)"><input name="dueAt" type="datetime-local" defaultValue={dueLocal}/></Field><Field label="Providência e justificativa"><textarea name="note" required minLength={3} maxLength={2000}/></Field><Field label="Próxima ação"><input name="nextAction" defaultValue={latest?.nextAction||''} maxLength={2000}/></Field><Button busy={busy}>Confirmar tratamento</Button>
   </form>;
}
