import {useState} from 'react';
import {Link,useParams,useSearchParams} from 'react-router-dom';
import {usePortal} from '../App';
import {can,number} from '../api';
import {Button} from '../ui';
import {Grid,Head,Pager,Result,display,dayLabel,root,stamp,useRead,type Row} from './common';
import {TripActions} from './Local';
import {OperationalTable,type OperationalColumn} from './OperationalTable';

const tabs=['Visão geral','Documentos','Volumes','Rastreamento','Prazos','Agendamentos','Descarga','Ocorrências','Tratamentos','Paletes','Histórico'];
export function TripPage(){
 const {trip=''}=useParams(),[params,setParams]=useSearchParams(),page=Number(params.get('page')||1),tab=params.get('tab')||'Visão geral',q=useRead('trips/'+encodeURIComponent(trip)+'?page='+page+(tab==='Ocorrências'?'&documentFilter=occurrence':'')),[operate,setOperate]=useState(false),{user}=usePortal();
 const change=(key:string,value:string)=>{const next=new URLSearchParams(params);next.set(key,value);if(key==='tab')next.delete('page');setParams(next);};
 return <Result q={q}>{d=>{const r=d.trip,docs=d.documents.items,session=d.session;
 const columns:OperationalColumn[]=[{id:'number',label:'Documento',cell:x=><Link to={root+'documentos/'+x.id}>{x.number}</Link>},{id:'type',label:'Tipo'},{id:'invoice',label:'Nota fiscal'},{id:'customer',label:'Destinatário'},{id:'volumes',label:'Volumes',numeric:true},{id:'originalDue',label:'Prazo original',cell:x=>dayLabel(x.originalDue)},{id:'currentDue',label:'Prazo atualizado',cell:x=>dayLabel(x.currentDue)},{id:'priority',label:'Prioridade'},{id:'physical',label:'Confirmação física'}];
 return <><Head title={'Viagem '+trip} sub={[r.status,r.line,r.origin].filter(Boolean).join(' · ')}><Link to={root+'torre'}>Voltar à torre</Link>{can(user,'operational','create')&&<Button onClick={()=>setOperate(true)}>Operar viagem</Button>}</Head><section className="panel ssa-block"><div className="ssa-facts">{[['Prioridade',r.priority],['Motorista',r.driver],['Cavalo',r.tractor],['Carreta 1',r.trailer1],['Carreta 2',r.trailer2],['Origem',r.origin],['Previsão a SSA',r.etaScope==='destination'?stamp(r.eta):'Sem previsão confirmada para o destino']].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{display(v)}</dd></div>)}</div><nav className="ssa-tabs" aria-label="Detalhes da viagem">{tabs.map(t=><button key={t} aria-current={t===tab?'page':undefined} onClick={()=>change('tab',t)}>{t}</button>)}</nav>
 {tab==='Visão geral'&&<><div className="ssa-kpis">{[['Documentos',r.docs??d.documents.total],['Volumes previstos',r.volumes??session?.expected],['Volumes registrados',session?.confirmed],['CT-es',r.cte],['RPS',r.rps]].map(([k,v])=><article className="panel ssa-kpi" key={k}><span>{k}</span><strong>{v==null?'—':number(Number(v))}</strong></article>)}</div><h2>Critérios de prioridade</h2><ul>{(r.reasons||['Nenhum critério adicional registrado.']).map((reason:string)=><li key={reason}>{reason}</li>)}</ul><h2>Fontes das informações</h2><dl className="ssa-facts">{Object.entries(d.sources||{}).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{display(v)}</dd></div>)}</dl></>}
 {['Documentos','Volumes','Prazos','Ocorrências'].includes(tab)&&<><p>{number(d.documents.total)} documentos {tab==='Ocorrências'?'com ocorrência registrada nesta viagem':'na viagem'}. A paginação abaixo pertence a esta relação.</p><OperationalTable persistSettings={false} rows={docs} columns={tab==='Ocorrências'?[...columns,{id:'occurrence',label:'Ocorrência'}]:columns}/><Pager total={d.documents.total} page={page} size={d.documents.pageSize} set={n=>change('page',String(n))}/></>}
 {tab==='Rastreamento'&&<><p>Previsões e posições conservam a referência da captura. Uma posição GPS não confirma uma chegada física.</p><Grid rows={d.tracking} cols={[[ 'Captura',x=>stamp(x.capturedAt)],['Última posição',x=>stamp(x.observedAt)],['Localização',x=>display(x.data?.location)],['Distância',x=>display(x.data?.distanceKm)],['Referência da distância',x=>display(x.data?.extra?.distanceScope)],['Previsão',x=>stamp(x.data?.extra?.eta)],['Referência da previsão',x=>display(x.data?.extra?.etaScope)]]}/><Link to={root+'apisul?q='+encodeURIComponent(trip)}>Conferir correspondência de rastreamento</Link></>}
 {tab==='Agendamentos'&&<><Grid rows={d.appointments} cols={[[ 'Situação','status'],['Início',x=>stamp(x.window_start)],['Fim',x=>stamp(x.window_end)],['Protocolo','protocol']]}/><Link to={root+'agendamentos'}>Abrir central de agendamentos</Link></>}
 {tab==='Descarga'&&(session?<><dl className="ssa-facts">{[['Etapa',session.status],['Chegada confirmada',stamp(session.arrived_at)],['Início',stamp(session.started_at)],['Conclusão',stamp(session.finished_at)],['Liberação',stamp(session.released_at)],['Previstos',session.expected],['Registrados',session.confirmed]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{display(v)}</dd></div>)}</dl><Link to={root+'descargas'}>Consultar operação física e docas</Link></>:<p>Não há chegada física confirmada nesta viagem.</p>)}
 {tab==='Descarga'&&d.unloadingHistory?.length>0&&<><h2>Conciliação Benner</h2><Grid rows={d.unloadingHistory} cols={[
  ['Referência',x=>stamp(x.reference_at)],['Iniciais','initial'],['Conciliados','conciliated'],['Restantes','remaining'],
  ['Em outra viagem','transferred'],['Sem conciliação','unknown'],['Divergências','discrepancies'],
  ['Estimativa',x=>x.initial>0?Math.round(100*x.conciliated/x.initial)+'%':'—'],
 ]}/></>}
 {tab==='Tratamentos'&&<Grid rows={d.treatments} cols={[[ 'Documento','document'],['Situação','status'],['Responsável','assignee'],['Justificativa','note'],['Próxima ação','nextAction'],['Registro',x=>stamp(x.createdAt)]]}/>}
 {tab==='Paletes'&&<><p>Somente transferências vinculadas pela equipe são apresentadas. RPS logísticas não geram movimentações de paletes automaticamente.</p><Grid rows={d.pallets?.rows||[]} cols={[[ 'RPS',x=><Link to={'/transfers?q='+encodeURIComponent(x.rps)}>{x.rps}</Link>],['Situação','status'],['Paletes',x=>(x.items||[]).reduce((n:number,item:Row)=>n+item.quantity,0)]]}/></>}
 {tab==='Histórico'&&<><p>Eventos registrados no Portal Operacional, com data de recebimento e sua fonte.</p><Grid rows={d.events} cols={[[ 'Data',x=>stamp(x.createdAt)],['Evento','kind'],['Fonte','source'],['Responsável','userName']]}/></>}
 </section>{operate&&<TripActions trip={r} close={()=>setOperate(false)}/>}</>;
 }}</Result>;
}
