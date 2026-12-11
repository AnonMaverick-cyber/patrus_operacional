import { Link } from 'react-router-dom';
import { usePortal } from '../App';
import { Field, Modal } from '../ui';
import { Access, Grid, Result, WriteForm, display, docLink, stamp, useRead, type Row } from './common';
const treatments:Record<string,string>={analysis:'Em análise',awaiting_unloading:'Aguardando descarregamento',awaiting_branch:'Aguardando outra filial',awaiting_appointment:'Aguardando agendamento',awaiting_client:'Aguardando cliente',awaiting_resolution:'Aguardando resolução de ocorrência',action_taken:'Providência realizada',resolved:'Resolvido'};
function Options({options}:{options:Record<string,string>}){return <>{Object.entries(options).map(([k,v])=><option key={k} value={k}>{v}</option>)}</>;}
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
