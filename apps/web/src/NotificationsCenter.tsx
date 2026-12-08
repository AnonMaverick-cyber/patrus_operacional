import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Archive, Bell, CheckCheck, Mail, MailOpen, ArrowUpRight } from 'lucide-react';
import { api, number, save } from './api';
import { Button, Empty, Field, Skeleton, useFeedback } from './ui';
import { usePortal } from './App';
import './notifications-center.css';

type Notification={id:string;title:string;message:string;link:string;read:boolean;archived:boolean;createdAt:string;severity:'critical'|'warning'|'info'};
type Page={rows:Notification[];total:number;unread:number;page:number;pageSize:number};
const labels={critical:'Crítica',warning:'Atenção',info:'Informativa'};
export function NotificationsCenter({onOpenRecord}:{onOpenRecord?:()=>void}={}){
 const {user}=usePortal(),[routeParams,setRouteParams]=useSearchParams(),client=useQueryClient(),{toast}=useFeedback();
 const [localParams,setLocalParams]=useState(()=>new URLSearchParams());
 const params=onOpenRecord?localParams:routeParams;
 const setParams=(value:URLSearchParams|Record<string,string>)=>{
   if(onOpenRecord)setLocalParams(new URLSearchParams(value));
   else setRouteParams(value,{replace:true});
 };
 const [busy,setBusy]=useState(false);
 const status=params.get('status')||'active',severity=params.get('severity')||'',page=Math.max(1,Number(params.get('page'))||1);
 const query=new URLSearchParams({status,page:String(page),pageSize:'20'});if(severity)query.set('severity',severity);
 const q=useQuery<Page>({queryKey:['notifications-center',user.id,user.branchId,query.toString()],queryFn:()=>api('/notifications-center?'+query),refetchInterval:30000});
 const set=(key:string,value:string)=>{const p=new URLSearchParams(params);p.delete('page');if(value)p.set(key,value);else p.delete(key);setParams(p);};
 const change=async(path:string,body:Record<string,unknown>,message?:string)=>{if(busy)return;setBusy(true);try{await save(path,body);await Promise.all([client.invalidateQueries({queryKey:['notifications-center']}),client.invalidateQueries({queryKey:['notifications-header']})]);if(message)toast(message);}catch(error){toast((error as Error).message,true);}finally{setBusy(false);}};
 return <div className="notification-center"><div className="page-heading"><div>{!onOpenRecord&&<><span className="eyebrow">ACOMPANHAMENTO OPERACIONAL</span><h1>Central de notificações</h1></>}<p>Alertas registrados para você na filial {user.branch.code}. {number(q.data?.unread||0)} não lidas.</p></div><div className="heading-actions"><Button variant="secondary" busy={busy} disabled={!q.data?.unread} onClick={()=>void change('/notifications-center/read-all',{},'Notificações marcadas como lidas.')}><CheckCheck size={16}/>Marcar todas como lidas</Button><Button variant="secondary" busy={busy} onClick={()=>void change('/notifications-center/archive-read',{},'Notificações lidas arquivadas.')}><Archive size={16}/>Arquivar lidas</Button></div></div>
 <section className="panel"><div className="ssa-toolbar"><Field label="Situação das notificações"><select value={status} onChange={e=>set('status',e.target.value)}><option value="active">Ativas</option><option value="unread">Não lidas</option><option value="read">Lidas</option><option value="archived">Arquivadas</option><option value="all">Todas</option></select></Field><Field label="Criticidade"><select value={severity} onChange={e=>set('severity',e.target.value)}><option value="">Todas</option>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field><small className="notification-policy">Criticidade calculada pela categoria registrada do alerta.</small></div>
 {q.isPending?<Skeleton/>:q.error?<p className="notice" role="alert">{q.error.message}</p>:<><div className="notification-entries">{q.data?.rows.map(n=><article key={n.id} className={(n.read?'read ':'')+n.severity}><span className="notification-bell-icon"><Bell size={20}/></span><div className="notification-content"><div className="notification-title"><strong>{n.title}</strong><span className={'notification-severity '+n.severity}>{labels[n.severity]}</span>{!n.read&&<span className="notification-unread">Não lida</span>}</div><p>{n.message}</p><time dateTime={n.createdAt}>{new Date(n.createdAt).toLocaleString('pt-BR',{timeZone:'America/Bahia'})}</time>{n.link.startsWith('/')&&!n.link.startsWith('//')&&<Link to={n.link} onClick={()=>{void change('/notifications/'+n.id,{read:true});onOpenRecord?.();}}>Abrir registro <ArrowUpRight size={14}/></Link>}</div><div className="notification-actions"><button className="icon-button" disabled={busy} aria-label={n.read?'Marcar como não lida':'Marcar como lida'} onClick={()=>void change('/notifications/'+n.id,{read:!n.read})}>{n.read?<Mail size={18}/>:<MailOpen size={18}/>}</button><button className="icon-button" disabled={busy} aria-label={n.archived?'Restaurar notificação':'Arquivar notificação'} onClick={()=>void change('/notifications/'+n.id,{archived:!n.archived})}><Archive size={18}/></button></div></article>)}</div>{!q.data?.rows.length&&<Empty title="Nenhuma notificação nesta seleção" description="Novos alertas aparecem a partir dos registros e das fontes da operação."/>}<div className="table-footer"><span>{number(q.data?.total||0)} notificações · Página {page} de {Math.max(1,Math.ceil((q.data?.total||0)/20))}</span><div><Button variant="ghost" disabled={page<=1} onClick={()=>setParams({...Object.fromEntries(params),page:String(page-1)})}>Anterior</Button><Button variant="ghost" disabled={page*20>=(q.data?.total||0)} onClick={()=>setParams({...Object.fromEntries(params),page:String(page+1)})}>Próxima</Button></div></div></>}
 </section></div>;
}
