import {useDocumentDetails} from './DocumentDetails';
import {appointmentStatus} from './appointment-status';
import {useState} from 'react';
import {Link} from 'react-router-dom';
import {Modal} from '../ui';
import {Grid,Pager,Result,dayLabel,display,root,stamp,useRead,type Row} from './common';
import {ArrivalCell,StatusBadge} from './TowerVisuals';

export function TowerTripDrawer({trip,query,close}:{trip:string;query:string;close:()=>void}){
 const details=useDocumentDetails();
 const params=new URLSearchParams(query);
 const [page,setPage]=useState(1);
 params.set('page',String(page));
 params.set('pageSize','8');
 const q=useRead('trips/'+encodeURIComponent(trip)+'?'+params,true,0);
 return <div className="op-drawer tower-trip-drawer"><Modal title={details.title || 'Viagem '+trip} onClose={close} wide>
  {details.detail}<div hidden={details.active}><Result q={q}>{data=>{
   const row=data.trip,docs=data.documents;
   const facts=[
    ['Prioridade',row.priority],['Linha',row.line],['Origem',row.origin],['Destino',row.destination],
    ['Motorista',row.driver],['Cavalo',row.tractor],['Carreta 1',row.trailer1],['Carreta 2',row.trailer2],
    ['Documentos em aberto',row.docs],['Volumes em aberto',row.volumes],
    ['Localização',row.location],['Km restantes',row.distanceScope==='destination'?row.distanceKm:null],
    ['Última posição',row.observedAt?stamp(row.observedAt):null],
   ];
   return <>
    <StatusBadge row={row}/>
    <dl className="ssa-facts">
     {facts.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value==null||value===''?'Informação indisponível':display(value)}</dd></div>)}
     <div><dt>Chegada</dt><dd><ArrivalCell row={row}/></dd></div>
    </dl>
    {row.trackingRequired&&!row.observedAt&&<p className="notice">Sem posição conciliada.</p>}
    {row.gpsStale&&row.observedAt&&<p className="notice">Dados de rastreamento desatualizados ou sem posição recente confirmada.</p>}
    <h3>Documentos transportados</h3>
    <Grid rows={docs.items} cols={[[ 'Documento',details.link],['Prioridade','priority'],['Agendamento confirmado',d=>stamp(d.scheduled)],['Última ocorrência','occurrence'],['Tipo','type'],['Destinatário','customer'],['Volumes','volumes'],['Prazo original',d=>dayLabel(d.originalDue)],['Prazo atualizado',d=>dayLabel(d.currentDue)]]}/>
    <Pager total={docs.total} page={page} size={docs.pageSize} set={setPage}/>
    <h3>Prazos por data</h3>
    <Grid rows={Object.entries(row.byDate||{}).sort(([a],[b])=>a.localeCompare(b)).map(([date,values])=>({date,...values as Row}))}
     cols={[[ 'Data',d=>dayLabel(d.date)],['Documentos','docs'],['Volumes','volumes'],['CT-es','cte'],['RPS','rps']]}/>
    <p>Sem prazo informado · {display(row.buckets?.none?.docs??0)} documentos</p>
    <h3>Pendências e finalização</h3>
    <p>{row.statusKey==='pendingFinalize'?'Finalização pendente na fonte.':row.statusKey==='finalized'?'Finalização confirmada pela fonte.':'Sem registro de finalização.'}</p>
    {!!row.reasons?.length&&<ul>{row.reasons.map((reason:string,index:number)=><li key={index}>{reason}</li>)}</ul>}
    {row.inconsistent&&<p className="notice">Identificadores divergentes na base. Confira a conciliação.</p>}
    <h3>Agendamentos</h3>
    <Grid rows={data.appointments} cols={[[ 'Situação',a=>appointmentStatus[a.status]||a.status],['Documentos desta viagem',a=>a.documents?.join(', ')],['Início',d=>stamp(d.window_start)],['Fim',d=>stamp(d.window_end)],['Protocolo','protocol']]}/>
    <h3>Descarga e conferência</h3>
    {data.session?<p>{row.status} · {data.session.confirmed} de {data.session.expected} volumes confirmados · chegada {stamp(data.session.arrived_at)}</p>:<p>Sem confirmação física registrada.</p>}
    <h3>Histórico operacional</h3>
    <Grid rows={data.events} cols={[[ 'Data',event=>stamp(event.createdAt)],['Evento','kind'],['Fonte','source']]}/>
    <Link className="button secondary" to={root+'viagens/'+encodeURIComponent(trip)}>Abrir ficha completa da viagem</Link>
   </>;
  }}</Result></div>
 </Modal></div>;
}
