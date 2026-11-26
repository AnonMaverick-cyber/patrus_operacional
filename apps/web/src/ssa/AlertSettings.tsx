import {Field} from '../ui';
import {Result,WriteForm,useRead} from './common';
import {roleNames} from '../api';
import {useState} from 'react';
function RecipientPicker({initial}:{initial:string[]}){
 const [selected,setSelected]=useState(initial),[text,setText]=useState(''),q=useRead('assignees?q='+encodeURIComponent(text));
 return <fieldset><legend>Colaboradores adicionais</legend><Field label="Buscar destinatário pelo nome"><input value={text} onChange={e=>setText(e.target.value)}/></Field>{selected.map(id=><input key={id} type="hidden" name={'user-'+id} value="1"/>)}
 <Result q={q}>{d=><>{d.rows.map((u:{id:string;name:string})=><label key={u.id}><input type="checkbox" checked={selected.includes(u.id)} onChange={()=>setSelected(selected.includes(u.id)?selected.filter(id=>id!==u.id):[...selected,u.id])}/>{u.name}</label>)}<p>{selected.length} colaborador(es) selecionado(s), além dos perfis.</p><button type="button" onClick={()=>setSelected([])}>Limpar colaboradores adicionais</button></>}</Result></fieldset>;
}
export function AlertSettings(){
 const q=useRead('settings/alerts');
 const roles=['ADMIN','SUPERVISOR','OPERATOR','CHECKER','DISTRIBUTION','SCHEDULER','VIEWER'];
 return <Result q={q}>{d=><section className="panel ssa-block"><h2>Política de notificações operacionais</h2><p>Alertas ficam dentro do portal. Condições sem mudança não geram novas notificações. Pendências persistentes são escalonadas para a supervisão.</p>
 <WriteForm path="settings/alerts" method="PATCH" prepare={v=>({enabled:v.enabled==='on',roles:roles.filter(r=>v['role-'+r]),userIds:Object.keys(v).filter(k=>k.startsWith('user-')).map(k=>k.slice(5)),
  start:v.start,end:v.end,severities:['critical','warning','info'].filter(r=>v['severity-'+r]),intervalMinutes:Number(v.intervalMinutes),pauseMinutes:Number(v.pauseMinutes),appointmentLeadMinutes:Number(v.appointmentLeadMinutes),escalationMinutes:Number(v.escalationMinutes)})}>
 <label><input name="enabled" type="checkbox" defaultChecked={d.enabled}/> Ativar notificações da torre</label>
 <fieldset><legend>Perfis destinatários</legend>{roles.map(r=><label key={r}><input type="checkbox" name={'role-'+r} defaultChecked={d.roles.includes(r)}/>{roleNames[r]||r}</label>)}</fieldset>
 <RecipientPicker initial={d.userIds}/>
 <fieldset><legend>Criticidade</legend>{Object.entries({critical:'Crítica',warning:'Atenção',info:'Informativa'}).map(([r,label])=><label key={r}><input type="checkbox" name={'severity-'+r} defaultChecked={d.severities.includes(r)}/>{label}</label>)}</fieldset>
 <Field label="Início do horário de notificações"><input type="time" name="start" defaultValue={d.start} required/></Field><Field label="Fim do horário de notificações"><input type="time" name="end" defaultValue={d.end} required/></Field>
 {Object.entries({intervalMinutes:'Verificar condições a cada (min)',pauseMinutes:'Pausa excessiva após (min)',appointmentLeadMinutes:'Antecedência dos agendamentos (min)',escalationMinutes:'Escalonar pendência após (min)'}).map(([k,label])=><Field key={k} label={label}><input name={k} type="number" min={1} max={k==='intervalMinutes'?60:k==='appointmentLeadMinutes'?10080:1440} defaultValue={d[k]} required/></Field>)}
 </WriteForm></section>}</Result>;
}
export function SummarySchedule(){const q=useRead('settings');return <Result q={q}>{d=><section className="panel ssa-block"><h2>Resumos por turno</h2><p>O horário principal permanece na configuração da torre. Cadastre até oito horários adicionais, separados por vírgula. O servidor registra o horário efetivo de geração e não reconstrói valores de turnos anteriores.</p><WriteForm path="settings" method="PATCH" prepare={v=>({summaryTimes:String(v.times||'').split(',').map(s=>s.trim()).filter(Boolean)})}><Field label="Horários adicionais dos resumos (Salvador)"><input name="times" defaultValue={d.summaryTimes.join(', ')} placeholder="06:00, 14:00, 22:00"/></Field></WriteForm></section>}</Result>;}
