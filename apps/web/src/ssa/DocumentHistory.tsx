import {Grid,dayLabel,stamp,type Row} from './common';

const eventLabels:Record<string,string>={arrive:'Chegada confirmada no pátio',assign:'Doca atribuída',position:'Posicionamento em doca',start:'Descarga iniciada',volume:'Volumes confirmados',pause:'Descarga pausada',resume:'Descarga retomada',discrepancy:'Divergência registrada',finish:'Descarga finalizada',check:'Conferência iniciada',release:'Carreta liberada'};
export function DeadlineEvidence({data}:{data:Row}) {
 const h=data.deadlineHistory;
 return <section><h2>Prazo calculado: {data.document.deadlineStatus}</h2><p>Origem: {data.document.deadlineSource} · {h?.changeCount||0} alteração(ões) observada(s){h?.lastChangedAt?' · Última alteração na referência '+stamp(h.lastChangedAt):''}</p>
 {data.document.customerRuleReason&&<p>Regra do cliente: {data.document.customerRulePriority} — {data.document.customerRuleReason}</p>}
 {data.document.hourlyCriticality&&<p className="notice">{data.document.hourlyCriticality} · Salvador: {stamp(data.document.due+'-03:00')}</p>}
 {data.document.deadlineDivergence&&<p className="notice" role="status">A situação importada diverge do prazo recalculado. Situação original: {data.document.originalSituation}.</p>}
 {h?.changes?.length>0&&<Grid rows={h.changes} cols={[[ 'Prazo anterior',r=>dayLabel(r.previous)],['Novo prazo',r=>dayLabel(r.due)],['Origem','source'],['Referência da fonte',r=>stamp(r.referenceAt)],['Recebido no portal',r=>stamp(r.receivedAt)],['Motivo',()=> 'Não informado pela fonte']]}/>}
 </section>;
}
export function LocalTimeline({events}:{events:Row[]}) {
 return <section><h2>Eventos operacionais registrados</h2><p>Horários registrados pelo servidor. Somente eventos vinculados ao manifesto confirmado deste documento.</p><Grid rows={events} cols={[[ 'Evento',r=>eventLabels[r.kind]||r.kind],['Viagem','trip'],['Registrado no portal',r=>stamp(r.receivedAt)]]}/></section>;
}
