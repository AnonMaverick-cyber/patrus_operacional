import {useState,type ReactNode} from 'react';
import {Button,Field,Modal} from '../ui';
import {offsetDay,operationalDay,presets,shortDay,specificDays} from './tower-dates';
import type {Row} from './common';
import type {TowerSettings} from './TowerVisuals';

export type UpdateQuery=(values:Record<string,string>)=>void;
export const towerUnits=[['docs','Documentos'],['volumes','Volumes'],['cte','CT-es'],['rps','RPS'],['scheduled','Documentos agendados'],['critical','Documentos críticos']];
export const trackingOptions=[['trackingMonitored','Monitoradas'],['trackingUnconfirmed','A confirmar'],['trackingStale','Desatualizadas'],['manualTracking','Manuais'],['trackingConflict','Divergentes'],['trackingUnavailable','Sem sincronização']];
const textFields=[['tripOrigin','Filial de origem'],['branch','Filial atual'],['line','Linha de viagem'],['driver','Motorista'],['tractor','Cavalo'],['trailer','Carreta'],['documentNumber','Número do CT-e ou RPS'],['client','Cliente'],['occurrenceText','Ocorrência'],['tripDestination','Filial de destino'],['vehicle','Veículo'],['epp','EPP'],['location','Localização']];
const selectField=(label:string,value:string,onChange:(value:string)=>void,options:string[][])=>
 <Field label={label}><select value={value} onChange={event=>onChange(event.target.value)}>{options.map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></Field>;

type Props={params:URLSearchParams;update:UpdateQuery;data?:Row;transfer:boolean};
export function PrimaryTowerFilters({params,update,data,transfer,search,setSearch}:Props&{search:string;setSearch:(s:string)=>void}){
 const distributed=params.get('includeDistributed')==='true';
 const selected=(params.get('statuses')||'').split(',').filter(Boolean);
 const status=selected.length>1?'multiple':selected[0]||'';
 const statuses=(data?.statusOptions||[]).filter((item:Row)=>item.kind==='status'&&(item.key!=='distribution'||distributed));
 return <>
  <Field label="Buscar viagem"><input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Viagem, placa ou motorista"/></Field>
  {!transfer&&selectField('Status',status,value=>update({statuses:value,filter:''}),[['','Todos'],...(status==='multiple'?[['multiple','Vários status']]:[]),...statuses.map((item:Row)=>[item.key,item.label])])}
  {selectField('Horizonte de vencimentos',params.get('horizon')||'7',horizon=>update({horizon}),[3,7,15,30].map(days=>[String(days),days+' dias']))}
  {!transfer&&<label className="tower-filter-check"><input type="checkbox" checked={distributed} onChange={event=>{
    const enabled=event.target.checked;
    update({includeDistributed:enabled?'true':'',distributedOrigin:enabled?'all':'',statuses:enabled&&selected.length?[...new Set([...selected,'distribution'])].join(','):selected.filter(key=>key!=='distribution').join(','),...(!enabled&&params.get('filter')==='distribution'?{filter:''}:{})});
  }}/>Incluir distribuídos para SSA</label>}
  {distributed&&!transfer&&selectField('Origem dos distribuídos',params.get('distributedOrigin')||'all',value=>update({distributedOrigin:value}),[['all','Todas as filiais'],...(data?.distributedOrigins||[]).map((item:Row)=>[item.value,item.value])])}
 </>;
}

export function AdvancedTowerFilters({params,update,data,transfer,children}:Props&{children?:ReactNode}){
 const [due,setDue]=useState(()=>({from:params.get('dueFrom')||'',to:params.get('dueTo')||''}));
 const bound=Boolean(due.from||due.to);
 return <div className="tower-filter-grid">
  {children}
  {textFields.map(([key,label])=><Field key={key} label={label}><input maxLength={150} value={params.get(key)||''} onChange={event=>update({[key]:event.target.value})}/></Field>)}
  <label className="tower-filter-check"><input type="checkbox" checked={params.get('bitrem')==='true'} onChange={event=>update({bitrem:event.target.checked?'true':''})}/>Somente bitrem</label>
  {selectField('Tipo de documento',params.get('type')||'',v=>update({type:v}),[['','Todos'],['CT-e','CT-e'],['RPS','RPS']])}
  {selectField('Agendamento',params.get('appointment')||'',v=>update({appointment:v}),[['','Todos'],['confirmed','Confirmado'],['pending','Pendente'],['none','Sem agendamento']])}
  {selectField('Criticidade',params.get('critical')==='true'?'critical':params.get('priority')||'',v=>update({priority:v==='critical'?'':v,critical:v==='critical'?'true':''}),[['','Todas'],['critical','P0 ou P1'],...['P0','P1','P2','P3','P4'].map(key=>[key,key])])}
  {selectField('Referência dos prazos',params.get('deadlineMode')||'updated',v=>update({deadlineMode:v}),[['updated','Prazo atualizado'],['original','Prazo original'],['comparison','Comparativo original / atualizado']])}
  {selectField('Situação do rastreamento',params.get('trackingFilter')||'',v=>update({trackingFilter:v}),[['','Todas'],...trackingOptions])}
  {selectField('Contar matriz por',params.get('mode')||'docs',v=>update({mode:v}),towerUnits)}
  {['etaFrom','etaTo'].map((key,index)=><Field key={key} label={index?'Chegada até':'Chegada a partir de'}><input type="date" value={params.get(key)||''} onChange={event=>update({[key]:event.target.value})}/></Field>)}
  {['kmMin','kmMax'].map((key,index)=><Field key={key} label={index?'Km restantes até':'Km restantes a partir de'}><input type="number" min={0} step="any" value={params.get(key)||''} onChange={e=>{if(e.target.validity.valid)update({[key]:e.target.value});}}/></Field>)}
  {([['hasOverdue','Com documentos vencidos'],['emptyOnly','Veículos vazios'],['finalizeOnly','Pendentes de finalização']] as const).map(([key,label])=><label className="tower-filter-check" key={key}><input type="checkbox" checked={params.get(key)==='true'} onChange={e=>update({[key]:e.target.checked?'true':''})}/>{label}</label>)}
  {!transfer&&<fieldset className="tower-filter-statuses"><legend>Status operacionais</legend>
   {(data?.statusOptions||[]).filter((s:Row)=>s.kind==='status').map((s:Row)=>{
    const selected=(params.get('statuses')||'').split(',').filter(Boolean),checked=selected.includes(s.key);
    return <label className="tower-filter-check" key={s.key}><input type="checkbox" checked={checked} onChange={()=>update({
      statuses:(checked?selected.filter(id=>id!==s.key):[...selected,s.key]).join(','),filter:'',
      ...(!checked&&s.key==='distribution'?{includeDistributed:'true'}:{}),
    })}/>{s.label}</label>;
   })}
  </fieldset>}
  <fieldset className="tower-due-filter">
   <legend>Filtrar documentos por vencimento</legend>
   <Field label="Vencimento inicial"><input type="date" value={due.from} max={due.to||undefined} onChange={e=>setDue({...due,from:e.target.value})}/></Field>
   <Field label="Vencimento final"><input type="date" value={due.to} min={due.from||undefined} onChange={e=>setDue({...due,to:e.target.value})}/></Field>
   <Button variant="secondary" disabled={!bound||Boolean(due.from&&due.to&&due.from>due.to)} onClick={()=>update({dueFrom:due.from,dueTo:due.to,dueDate:'',dueBefore:''})}>Aplicar intervalo</Button>
   <Button variant="ghost" onClick={()=>{setDue({from:'',to:''});update({dueFrom:'',dueTo:'',dueDate:'',dueBefore:''});}}>Limpar vencimento</Button>
  </fieldset>
 </div>;
}

export function TowerDateSettings({params,update,settings,onSettings,onClose,day=operationalDay()}:{
 params:URLSearchParams;update:UpdateQuery;settings:TowerSettings;onSettings:(patch:Partial<TowerSettings>)=>void;onClose:()=>void;day?:string;
}){
 const initial=params.get('deadlinePreset')||(params.has('deadlineFrom')?'custom':'range');
 const [period,setPeriod]=useState(initial),[from,setFrom]=useState(params.get('deadlineFrom')||day),[to,setTo]=useState(params.get('deadlineTo')||offsetDay(day,7));
 const [dates,setDates]=useState(()=>specificDays(params.get('displayDates'))),[dayInput,setDayInput]=useState(day),[options,setOptions]=useState(settings);
 const toggles=[['hideEmptyDates','Ocultar datas sem documentos'],['hideZeroValues','Ocultar zeros'],['showWeekends','Exibir fins de semana'],['showOverdue','Exibir vencidos'],['showNoDeadline','Exibir sem prazo']] as const;
 const invalid=period==='custom'?(!from||!to||from>to||Date.parse(to)-Date.parse(from)>365*86400000):period==='specific'&&!dates.length;
 const choices=presets.some(([id])=>id===period)?presets:[...presets,[period,'Período salvo']];
 return <div className="op-drawer tower-filter-drawer"><Modal title="Colunas de datas" subtitle="Estas opções alteram a matriz. O filtro de documentos é aplicado separadamente." onClose={onClose}>
  <div className="tower-filter-grid">
   {selectField('Datas exibidas',period,value=>{setPeriod(value);if(value==='all'&&options.dateGrouping==='day')setOptions({...options,dateGrouping:'month'});},choices)}
   {selectField('Agrupar datas',options.dateGrouping,value=>setOptions({...options,dateGrouping:value as TowerSettings['dateGrouping']}),[['day','Por dia'],['week','Por semana'],['month','Por mês']])}
   {period==='custom'&&<><Field label="Primeira coluna"><input type="date" value={from} max={to} onChange={e=>setFrom(e.target.value)}/></Field><Field label="Última coluna"><input type="date" value={to} min={from} onChange={e=>setTo(e.target.value)}/></Field></>}
   {period==='specific'&&<div className="tower-due-filter"><Field label="Adicionar data"><input type="date" value={dayInput} onChange={e=>setDayInput(e.target.value)}/></Field><Button variant="secondary" disabled={!dayInput||dates.includes(dayInput)||dates.length>=366} onClick={()=>setDates([...dates,dayInput].sort())}>Adicionar</Button><div className="tower-filter-chips">{dates.map(date=><button type="button" key={date} onClick={()=>setDates(dates.filter(v=>v!==date))} aria-label={'Remover '+date}>{shortDay(date)} ×</button>)}</div></div>}
   {toggles.map(([key,label])=><label key={key} className="tower-filter-check"><input type="checkbox" checked={options[key]} onChange={e=>setOptions({...options,[key]:e.target.checked})}/>{label}</label>)}
  </div>
  <div className="tower-drawer-footer"><Button variant="ghost" onClick={onClose}>Cancelar</Button><Button disabled={invalid} onClick={()=>{
   update({deadlinePreset:period==='range'?'':period,deadlineFrom:period==='custom'?from:'',deadlineTo:period==='custom'?to:'',displayDates:period==='specific'?dates.join(','):''});
   onSettings({...Object.fromEntries(toggles.map(([key])=>[key,options[key]])),dateGrouping:options.dateGrouping});onClose();
  }}>Aplicar colunas</Button></div>
 </Modal></div>;
}
