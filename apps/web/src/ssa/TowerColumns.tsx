import {Ellipsis} from 'lucide-react';
import {number} from '../api';
import {stamp,type Row} from './common';
import type {OperationalColumn} from './OperationalTable';
import {ArrivalCell,StatusBadge,type TowerSettings} from './TowerVisuals';
import {dateValue,type DateColumn} from './tower-dates';

export function UnloadingProgress({row}:{row:Row}){
 const benner=row.bennerProgress;
 const local=Number(row.expected)>0&&!!row.localUpdatedAt;
 if(!local&&(!benner?.initial||benner.reference_at===benner.initial_at))return null;
 const initial=Number(local?row.expected:benner.initial),confirmed=Number(local?row.confirmed:benner.conciliated);
 const remaining=local?Math.max(0,initial-confirmed):Number(benner.remaining);
 const percent=Math.min(100,Math.round(100*confirmed/initial));
 const source=local?'Conferência física':'Estimativa Benner';
 const text=`${source} · ${number(initial)} iniciais · ${number(confirmed)} ${local?'confirmados':'conciliados'} · ${number(remaining)} restantes · ${stamp(local?row.localUpdatedAt:benner.reference_at)}`;
 return <div className="tower-progress" title={text}><progress aria-label={text} max={100} value={percent}/><small>{percent}% · {number(remaining)} restantes</small></div>;
}

export function TowerColumns({data,settings,dates,unit,showTrip,showDocuments,showActions}:{
 data:Row;settings:TowerSettings;dates:DateColumn[];unit:string;
 showTrip:(id:string)=>void;showDocuments:(row:Row|null,column?:DateColumn)=>void;showActions:(row:Row)=>void;
}):OperationalColumn[]{
 const datesAndTotals:DateColumn[]=[
  {id:'overdue',label:'Vencidos',days:[],tone:'past'},
  {id:'before',label:'Antes do período',days:[]},
  ...dates,
  {id:'after',label:'Após o período',days:[]},{id:'none',label:'Sem prazo',days:[]},
 ];
 return [
  {id:'trip',label:'Carreta / viagem',sort:'trailer1',cell:row=><div className="tower-cell-stack">
   <b>{row.trailer1||'Sem placa'}{row.trailer2&&row.trailer2!==row.trailer1&&settings.hidden.includes('trailer2')&&<small>{row.trailer2}</small>}</b>
   <button type="button" className="tower-data-link" onClick={()=>showTrip(row.trip)}>{row.trip}</button>
  </div>},
  {id:'status',label:'Status / prioridade',sort:'status',cell:row=><div className="tower-cell-stack">
   <div className="tower-status-line"><StatusBadge row={row} compact/><button type="button" className={'ct-priority '+row.priority} title={(row.reasons||[]).join(' · ')} aria-label={'Justificativa da prioridade '+row.priority+' da viagem '+row.trip} onClick={()=>showTrip(row.trip)}>{row.priority}</button></div>
   {(row.dock||row.inconsistent||row.trackingConflict||row.discrepancies>0)&&<small>{[row.dock?'Doca '+row.dock:null,row.inconsistent||row.trackingConflict||row.discrepancies>0?'Divergência':null].filter(Boolean).join(' · ')}</small>}
  </div>},
  {id:'line',label:'Linha',sort:'line'},
  {id:'driver',label:'Motorista / cavalo',sort:'driver',cell:row=><div className="tower-cell-stack"><span>{row.driver||'A definir'}</span>{settings.hidden.includes('tractor')&&<small>{row.tractor||'A definir'}</small>}</div>},
  {id:'volumes',label:'Volumes',sort:'volumes',numeric:true,cell:row=><><b>{number(row.volumes)}</b>{row.statusKey==='unloading'&&settings.hidden.includes('progress')&&<UnloadingProgress row={row}/>}</>},
  {id:'location',label:'Localização / chegada',sort:'distanceKm',cell:row=><div className="tower-cell-stack">
   <span>{row.location||'—'}</span>
   {row.statusKey==='transfer'&&<small>{[
    row.distanceScope==='destination'&&row.distanceKm!=null&&settings.hidden.includes('distanceKm')?number(row.distanceKm)+' km':null,
    row.eta&&settings.hidden.includes('eta')?(row.etaScope==='destination'?'Chegada ':'Parada ')+stamp(row.eta):null,
    row.gpsStale?'GPS a confirmar':null,
   ].filter(Boolean).join(' · ')}</small>}
  </div>},
  ...datesAndTotals.map(column=>({
   id:column.id,label:column.label,numeric:true,className:'tower-date-cell'+(column.tone?' deadline-'+column.tone:''),
   value:(row:Row)=>dateValue(row,column.id,unit,data.day,column.days),
   cell:(row:Row)=>{
    const value=dateValue(row,column.id,unit,data.day,column.days);
    return value?<button type="button" className="tower-data-link" onClick={()=>showDocuments(row,column)}>{number(value)}</button>:settings.hideZeroValues?<span aria-label="0">—</span>:'0';
   },
  })),
  {id:'totalGeneral',label:'Total geral',sort:'totalGeneral',numeric:true,cell:row=><button type="button" className="tower-data-link" onClick={()=>showDocuments(row)}>{number(row.totalGeneral)}</button>},
  {id:'actions',label:'Ações',cell:row=><button type="button" className="tower-row-action" aria-label={'Ações da viagem '+row.trip} onClick={()=>showActions(row)}><Ellipsis size={18}/></button>},
  {id:'priority',label:'Prioridade',sort:'priority',cell:row=><span title={(row.reasons||[]).join(' · ')}>{row.priority}</span>},
  ...[['trailer1','Carreta 1'],['trailer2','Carreta 2'],['tractor','Cavalo']].map(([id,label])=>({id,label,sort:id,total:true})),
  ...[['docs','Documentos'],['cte','CT-es'],['rps','RPS'],['weight','Peso (kg)']].map(([id,label])=>({id,label,sort:id,numeric:true})),
  {id:'distanceKm',label:'Distância até SSA',sort:'distanceKm',cell:row=>row.statusKey==='transfer'&&row.distanceScope==='destination'&&row.distanceKm!=null?number(row.distanceKm)+' km':'—'},
  {id:'eta',label:'Previsão de chegada',sort:'eta',cell:row=>!row.presenceAtUnit&&row.statusKey==='transfer'&&row.eta?<ArrivalCell row={row}/>:'—'},
  {id:'observedAt',label:'Última posição GPS',cell:row=>row.statusKey==='transfer'?stamp(row.observedAt):'—'},
  {id:'nextStop',label:'Próxima parada',cell:row=>row.statusKey==='transfer'?row.nextStop||'—':'—'},
  {id:'arrivedAt',label:'Chegada efetiva',cell:row=>stamp(row.arrivedAt)},
  {id:'dock',label:'Doca'},
  {id:'waitMinutes',label:'Tempo no pátio',sort:'waitMinutes',cell:row=>row.waitMinutes==null?'—':number(row.waitMinutes)+' min'},
  {id:'progress',label:'Progresso da descarga',cell:row=><UnloadingProgress row={row}/>},
 ];
}
