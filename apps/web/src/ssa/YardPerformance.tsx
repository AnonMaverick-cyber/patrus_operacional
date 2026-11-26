import {Grid,Result,stamp,useRead,type Row} from './common';
export function YardPerformance(){
 const q=useRead('yard',true,15000);
 return <Result q={q}>{d=><section className="panel ssa-block"><h2>Ritmo e previsão de conclusão</h2><p>Calculados a partir dos volumes confirmados e do tempo ativo registrado. Uma pausa suspende a previsão de conclusão. A liberação da doca também depende da conferência.</p>
 <Grid rows={d.sessions} cols={[[ 'Viagem','trip'],['Prioridade','priority'],['Doca','dock'],['Espera no pátio (min)','yardMinutes'],['Tempo ativo (min)',r=>Math.floor(r.activeSeconds/60)],['Pausas (min)',r=>Math.floor(r.pauseSeconds/60)],['Ritmo (volumes/h)','volumesPerHour'],['Conclusão estimada',r=><span title={r.estimateReason}>{r.estimatedFinish?stamp(r.estimatedFinish):'Indeterminada'}</span>],['Documentos críticos',r=><a href={'/operacional/documentos?filter=critical&trip='+encodeURIComponent(r.trip)}>Consultar carga</a>]]}/>
 </section>}</Result>;
}
