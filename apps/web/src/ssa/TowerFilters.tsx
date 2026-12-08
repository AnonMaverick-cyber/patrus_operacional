import {useState} from 'react';
import {Button,Field,Modal} from '../ui';
import {offsetDay,operationalDay,presets,shortDay,specificDays} from './tower-dates';
import type {Row} from './common';
import type {TowerSettings} from './TowerVisuals';

export type UpdateQuery=(values:Record<string,string>)=>void;
export const towerUnits=[['docs','Documentos'],['volumes','Volumes'],['cte','CT-es'],['rps','RPS'],['scheduled','Documentos agendados'],['critical','Documentos críticos']];
export const trackingOptions=[['trackingMonitored','Monitoradas'],['trackingUnconfirmed','A confirmar'],['trackingStale','Desatualizadas'],['manualTracking','Manuais'],['trackingConflict','Divergentes'],['trackingUnavailable','Sem sincronização']];
const selectField=(label:string,value:string,onChange:(value:string)=>void,options:string[][])=>
 <Field label={label}><select value={value} onChange={event=>onChange(event.target.value)}>{options.map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></Field>;

type Props={id:string;params:URLSearchParams;update:UpdateQuery;data?:Row;transfer:boolean};
const groups=[
 {id:'trip',label:'Viagem e rota'},
 {id:'documents',label:'Documentos e prazos'},
 {id:'tracking',label:'Rastreamento'},
 {id:'status',label:'Situação'},
] as const;
type Group=typeof groups[number]['id'];
const tripFields=[['tripOrigin','Filial de origem'],['tripDestination','Filial de destino'],['branch','Filial atual'],
 ['line','Linha de viagem'],['driver','Motorista'],['tractor','Cavalo'],['trailer','Carreta'],['vehicle','Veículo']];
const documentFields=[['documentNumber','Número do CT-e ou RPS'],['client','Cliente'],['epp','EPP'],['occurrenceText','Ocorrência']];
const statusFilters=[['emptyOnly','Veículos vazios'],['finalizeOnly','Pendentes de finalização']];
const contextKeys=new Set(['q','page','pageSize','sort','groupBy','mode','deadlineMode','deadlinePreset','deadlineFrom','deadlineTo','displayDates','horizon']);

export function AdvancedTowerFilters({id,params,update,data,transfer}:Props){
 const [group,setGroup]=useState<Group>('trip');
 const scope=JSON.stringify([...params].filter(([key])=>!contextKeys.has(key)).sort(([a],[b])=>a.localeCompare(b)));
 const [draft,setDraft]=useState<{scope:string;values:Record<string,string>}>({scope,values:{}});
 const edits=draft.scope===scope?draft.values:{};
 const value=(key:string)=>edits[key]??params.get(key)??'';
 const change=(patch:Record<string,string>)=>setDraft({scope,values:{...edits,...patch}});
 const changes=Object.entries(edits)
  .map(([key,next])=>[key,next.trim()])
  .filter(([key,next])=>next!==(params.get(key)??''));
 const pending=changes.length>0;
 const rangeInverted=(from:string,to:string)=>Boolean(value(from)&&value(to)&&value(from)>value(to));
 const invalid=rangeInverted('dueFrom','dueTo')?'O vencimento inicial deve ser anterior ou igual ao final.'
  :rangeInverted('etaFrom','etaTo')?'A data inicial de chegada deve ser anterior ou igual à final.'
  :value('kmMin')&&value('kmMax')&&Number(value('kmMin'))>Number(value('kmMax'))?'A distância mínima deve ser menor ou igual à máxima.':'';
 const statuses=(data?.statusOptions||[]).filter((item:Row)=>item.kind==='status');
 const legacyStatus=value('filter');
 const selected=value('statuses').split(',').filter(Boolean);
 if(!transfer&&!selected.length&&statuses.some((item:Row)=>item.key===legacyStatus))selected.push(legacyStatus);
 const textFields=(fields:string[][])=>fields.map(([key,label])=><Field key={key} label={label}>
  <input maxLength={150} value={value(key)} onChange={e=>change({[key]:e.target.value})}/>
 </Field>);
 const checkbox=(key:string,label:string)=><label key={key} className="tower-filter-check">
  <input type="checkbox" checked={value(key)==='true'} onChange={e=>change({[key]:e.target.checked?'true':''})}/>{label}
 </label>;
 const dateField=(key:string,label:string)=><Field label={label}><input type="date" value={value(key)}
  onChange={e=>change({[key]:e.target.value})}/></Field>;
 const distanceField=(key:string,label:string)=><Field label={label}><input type="number" min={0} step="any" inputMode="decimal" value={value(key)}
  onChange={e=>{if(e.target.validity.valid)change({[key]:e.target.value});}}/></Field>;
 return <form id={id} className="tower-advanced" aria-label="Filtros avançados" onSubmit={e=>{
  e.preventDefault();
  if(!pending||invalid)return;
  const patch=Object.fromEntries(changes);
  if('dueFrom' in patch||'dueTo' in patch)Object.assign(patch,{dueDate:'',dueBefore:'',dueAfter:'',dueDates:''});
  update(patch);
  setDraft({scope,values:{}});
 }}>
  <div className="tower-advanced-groups" role="group" aria-label="Categorias de filtros">
   {groups.map(item=><button type="button" key={item.id} aria-pressed={group===item.id} onClick={()=>setGroup(item.id)}>{item.label}</button>)}
  </div>
  <div className="tower-advanced-fields">
   {group==='trip'&&<>{textFields(tripFields)}{checkbox('bitrem','Somente bitrem')}</>}
   {group==='documents'&&<>
    {textFields(documentFields)}
    {selectField('Tipo de documento',value('type'),v=>change({type:v}),[['','Todos'],['CT-e','CT-e'],['RPS','RPS']])}
    {selectField('Agendamento',value('appointment'),v=>change({appointment:v}),[['','Todos'],['confirmed','Confirmado'],['pending','Pendente'],['none','Sem agendamento']])}
    {dateField('dueFrom','Vencimento inicial')}
    {dateField('dueTo','Vencimento final')}
    {checkbox('hasOverdue','Com documentos vencidos')}
   </>}
   {group==='tracking'&&<>
    {textFields([['location','Localização']])}
    {selectField('Situação do rastreamento',value('trackingFilter'),v=>change({trackingFilter:v}),[['','Todas'],...trackingOptions])}
    {dateField('etaFrom','Chegada a partir de')}
    {dateField('etaTo','Chegada até')}
    {distanceField('kmMin','Distância mínima (km)')}
    {distanceField('kmMax','Distância máxima (km)')}
   </>}
   {group==='status'&&<>
    {selectField('Criticidade',value('critical')==='true'?'critical':value('priority'),v=>change({priority:v==='critical'?'':v,critical:v==='critical'?'true':''}),
     [['','Todas'],['critical','P0 ou P1'],...['P0','P1','P2','P3','P4'].map(key=>[key,key])])}
    {statusFilters.map(([key,label])=>checkbox(key,label))}
    {!transfer&&<label className="tower-filter-check"><input type="checkbox" checked={value('includeDistributed')==='true'}
     onChange={e=>change(e.target.checked?{includeDistributed:'true'}:{includeDistributed:'',distributedOrigin:'',
      statuses:value('statuses').split(',').filter(key=>key!=='distribution').join(','),
      ...(legacyStatus==='distribution'?{filter:''}:{})})}/>Incluir cargas distribuídas</label>}
    {!transfer&&value('includeDistributed')==='true'&&<Field label="Origem dos distribuídos">
     <input list={id+'-origens'} maxLength={120} placeholder="Todas as filiais" value={value('distributedOrigin')==='all'?'':value('distributedOrigin')}
      onChange={e=>change({distributedOrigin:e.target.value})}/>
     <datalist id={id+'-origens'}>{(data?.distributedOrigins||[]).map((item:Row)=><option key={item.value} value={item.value}/>)}</datalist>
    </Field>}
    {!transfer&&<fieldset className="tower-advanced-statuses"><legend>Status operacionais</legend>
     {statuses.map((item:Row)=>{
      const checked=selected.includes(item.key);
      return <label className="tower-filter-check" key={item.key}><input type="checkbox" checked={checked} onChange={()=>change({
       statuses:(checked?selected.filter(key=>key!==item.key):[...selected,item.key]).join(','),filter:'',
       ...(!checked&&item.key==='distribution'?{includeDistributed:'true'}:{}),
      })}/>{item.label}</label>;
     })}
    </fieldset>}
   </>}
  </div>
  <div className="tower-advanced-actions">
   {invalid&&<p role="alert">{invalid}</p>}
   {pending&&<Button type="button" variant="ghost" onClick={()=>setDraft({scope,values:{}})}>Descartar alterações</Button>}
   <Button type="submit" disabled={!pending||Boolean(invalid)}>Aplicar filtros</Button>
  </div>
 </form>;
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
   update({deadlinePreset:period,deadlineFrom:period==='custom'?from:'',deadlineTo:period==='custom'?to:'',displayDates:period==='specific'?dates.join(','):''});
   onSettings({...Object.fromEntries(toggles.map(([key])=>[key,options[key]])),dateGrouping:options.dateGrouping});onClose();
  }}>Aplicar colunas</Button></div>
 </Modal></div>;
}
