import { useState } from 'react';
import { Link } from 'react-router-dom';
import { OperationalAttachments } from './OperationalAttachments';
import { usePortal } from '../App';
import { Field, Modal } from '../ui';
import { Access, Grid, Result, WriteForm, display, docLink, stamp, useRead, type Row } from './common';
const appointments:Record<string,string>={identified:'Cliente agendado identificado',needed:'Necessita agendamento',requested:'Solicitação enviada',pending:'Aguardando confirmação',confirmed:'Confirmado',reschedule:'Reagendamento necessário',cancelled:'Cancelado',delivered:'Entregue'};
const treatments:Record<string,string>={analysis:'Em análise',awaiting_unloading:'Aguardando descarregamento',awaiting_branch:'Aguardando outra filial',awaiting_appointment:'Aguardando agendamento',awaiting_client:'Aguardando cliente',awaiting_resolution:'Aguardando resolução de ocorrência',action_taken:'Providência realizada',resolved:'Resolvido'};
function Options({options}:{options:Record<string,string>}){return <>{Object.entries(options).map(([k,v])=><option key={k} value={k}>{v}</option>)}</>;}
function BahiaDate(value?:string){if(!value)return '';const n=new Date(value);return isNaN(n.getTime())?'':new Date(n.getTime()-3*3600*1000).toISOString().slice(0,16);}
function eta(value:any){return value?value+':00-03:00':undefined}
export function TripActions({trip,close}:{trip:Row,close:()=>void}){
 const {user}=usePortal();
 return <Modal title={'Viagem '+trip.trip} onClose={close} wide><div className="ssa-actions"><Link to={docLink({trip:trip.trip})}>Abrir documentos</Link></div><dl className="ssa-facts">{[['Motorista',trip.driver],['Linha',trip.line],['Cavalo',trip.tractor],['Carretas',[trip.trailer1,trip.trailer2].filter(Boolean).join(' / ')],['Prioridade',trip.priority],['Pontuação',trip.score]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{display(v)}</dd></div>)}</dl>
 {(trip.reasons||[]).map((v:string)=><p key={v}>{v}</p>)}{trip.inconsistent&&<p className="notice">Identificações divergentes entre documentos. Confira os veículos, o motorista e a linha.</p>}
 <Access user={user} action="approve"><details><summary>Alterar prioridade</summary><WriteForm path="priority-overrides" prepare={v=>({...v,trip:trip.trip})} after={close}><Field label="Prioridade"><select name="priority" defaultValue={trip.priority}>{['P0','P1','P2','P3','P4'].map(p=><option key={p}>{p}</option>)}</select></Field><Field label="Justificativa"><textarea name="note" minLength={5} required/></Field></WriteForm></details></Access>
 </Modal>;
}
export function DocTreatment({id}:{id:string}){
 const {user}=usePortal(),q=useRead('treatments?documentId='+id);
 return <><Result q={q}>{d=><Grid rows={d.rows||d} cols={[[ 'Tratamento',r=>treatments[r.status]||r.status],['Providência','note'],['Responsável','assignee'],['Próxima ação','next_action'],['Prazo',r=>stamp(r.due_at)],['Registrado',r=>stamp(r.created_at)]]}/>}</Result>
 <Access user={user} action="treat"><h3>Registrar acompanhamento</h3><p>Registro por {user.name}</p><WriteForm path="treatments" prepare={v=>({...v,documents:[id],dueAt:eta(v.dueAt)})}><Field label="Tratamento"><select name="status"><Options options={treatments}/></select></Field><Field label="Providência"><textarea name="note" minLength={3} required/></Field><Field label="Próxima ação"><input name="nextAction"/></Field><Field label="Prazo para tratamento"><input name="dueAt" type="datetime-local"/></Field></WriteForm></Access></>;
}
function DocPicker({ids,setIds,initial}:{ids:string[],setIds:(v:string[])=>void,initial?:Row}){
 const [text,change]=useState(''),q=useRead('documents?pageSize=12&q='+encodeURIComponent(text),text.length>=2);
 const [names,setNames]=useState<Record<string,string>>(()=>Object.fromEntries((initial?.documents||[]).map((id:string,i:number)=>[id,initial?.document_numbers?.[i]||id])));return <fieldset className="ssa-picker"><legend>Documentos vinculados</legend><Field label="Buscar pelo número do documento"><input value={text} onChange={e=>change(e.target.value)}/></Field>{text.length>=2&&<Result q={q}>{d=><div className="ssa-actions">{d.items.map((r:Row)=><button type="button" key={r.id} disabled={ids.includes(r.id)} onClick={()=>{setIds([...ids,r.id]);setNames({...names,[r.id]:r.type+' '+r.number});change('')}}>{r.type} {r.number} · {r.branch}</button>)}</div>}</Result>}{ids.map(id=><button type="button" key={id} onClick={()=>setIds(ids.filter(x=>x!==id))}>{names[id]||'Documento selecionado'} ×</button>)}</fieldset>;
}
export function AppointmentForm({record,close}:{record:Row,close:()=>void}){
 const [ids,setIds]=useState<string[]>(record.documents||[]),[status,setStatus]=useState(record.status||'needed');
 const previousStart=BahiaDate(record.window_start),previousEnd=BahiaDate(record.window_end);
 const [start,setStart]=useState(previousStart),[end,setEnd]=useState(previousEnd);
 const rescheduled=!!record.id && !!record.window_start && (start!==previousStart || end!==previousEnd);
 return <Modal title={record.id?'Atualizar agendamento':'Novo agendamento'} onClose={close} wide><WriteForm path={'appointments'+(record.id?'/'+record.id:'')} method={record.id?'PATCH':'POST'} after={close} prepare={v=>{if(!ids.length)throw new Error('Selecione pelo menos um documento.');return {version:record.version,documents:ids,status,
   windowStart:record.id&&start===previousStart?undefined:eta(start)??null,
   windowEnd:record.id&&end===previousEnd?undefined:eta(end)??null,
   rescheduleReason:rescheduled?v.rescheduleReason:undefined,protocol:v.protocol||'',note:v.note||'',details:{...record.details,order:v.order,address:v.address,vehicle:v.vehicle,contact:v.contact}};}}>
 <DocPicker ids={ids} setIds={setIds} initial={record}/><Field label="Situação"><select value={status} onChange={e=>setStatus(e.target.value)}><Options options={appointments}/></select></Field>
 <Field label="Início da janela (Salvador)"><input type="datetime-local" name="windowStart" value={start} onChange={e=>setStart(e.target.value)} required={status==='confirmed'}/></Field><Field label="Fim da janela"><input type="datetime-local" name="windowEnd" value={end} onChange={e=>setEnd(e.target.value)} required={status==='confirmed'}/></Field>
 {rescheduled&&<Field label="Motivo da mudança da janela"><textarea name="rescheduleReason" required maxLength={1000}/></Field>}
 {[['protocol','Protocolo'],['order','Pedido'],['address','Endereço'],['contact','Contato'],['vehicle','Veículo necessário'],['note','Observações']].map(([k,v])=><Field label={v} key={k}><input name={k} defaultValue={record[k]||record.details?.[k]||''}/></Field>)}</WriteForm>{record.id&&<OperationalAttachments kind="appointment" id={record.id}/>}</Modal>;
}

