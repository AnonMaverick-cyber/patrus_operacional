import {ManagementList, ManagementSummary} from './TripManagement';
import {DeadlineLoadTable,deadlineLoad} from './DeadlineLoadTable';
import {TripDocumentSignals} from './TripDocumentSignals';
import {useEffect,useId,useRef,useState,type KeyboardEvent,type ReactNode} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {Link,useSearchParams} from 'react-router-dom';
import {ArrowDown,CalendarDays,ChevronDown,ChevronLeft,ChevronRight,Ellipsis,FileDown,FileText,Filter,LayoutList,MapPin,Maximize,Minimize,Moon,RefreshCw,Search,Settings2,Star,Sun,Table2,Truck,X} from 'lucide-react';
import {usePortal} from '../App';
import {download,number,save} from '../api';
import {uuid} from '../id';
import {Button,Field,Modal,useFeedback} from '../ui';
import {Access,dayLabel,Result,root,stamp,useRead,type Row} from './common';
import {TripActions} from './Local';
import {DocumentDrawer,OperationalTable,type OperationalColumn,type OperationalGroup} from './OperationalTable';
import {TowerCustomization,towerGroupOptions} from './TowerCustomization';
import {TowerTripDrawer} from './TowerTripDrawer';
import {TowerAnalytics,TowerDeadlines,TowerCriticality,TowerMetrics,TowerStatusFilters,type DeadlineSlice} from './TowerAnalytics';
import {AdvancedTowerFilters,TowerDateSettings,towerUnits,trackingOptions} from './TowerFilters';
import {dateColumns,dateValue,offsetDay,planningDays,rangeForPreset,shortDay,specificDays,weekday,type DateColumn} from './tower-dates';
import {UnloadingProgress} from './TowerColumns';
import {ArrivalCell,FinalDistanceCell,LocationCell,builtinTowerViews,legacyTowerViews,defaultTowerSettings,StatusBadge,type TowerSettings} from './TowerVisuals';
import './tower-table.css';
import './tower-location.css';
import './tower-refresh.css';
import './tower-patrus.css';

type View={id:string;name:string;settings:TowerSettings};
type ViewAction='save'|'copy'|'rename'|'delete';
const defaults=[...builtinTowerViews,...legacyTowerViews];
const filterLabels:Record<string,string>={
 q:'Busca',filter:'Situação',trackingFilter:'Rastreamento',driver:'Motorista',tractor:'Cavalo',trailer:'Carreta',vehicle:'Veículo',
 line:'Linha',origin:'Origem do documento',branch:'Filial',destination:'Destino do documento',tripOrigin:'Origem da viagem',
 tripDestination:'Destino da viagem',client:'Cliente',epp:'EPP',priority:'Prioridade',type:'Tipo',
 etaFrom:'Chegada a partir de',etaTo:'Chegada até',kmMin:'Km mínimos',kmMax:'Km máximos',location:'Localização',
 dueFrom:'Vencimento a partir de',dueTo:'Vencimento até',dueDate:'Vencimento',dueBefore:'Vencimento antes de',
 dueAfter:'Vencimento após',dueDates:'Datas de vencimento',reportDeadline:'Prazo original',documentNumber:'Documento',occurrenceText:'Ocorrência',
 appointment:'Agendamento',hasOverdue:'Com documentos vencidos',emptyOnly:'Veículos vazios',finalizeOnly:'Pendentes de finalização',
 bitrem:'Somente bitrem',includeDistributed:'Inclui distribuídos',distributedOrigin:'Origem dos distribuídos',
};
const horizonOptions=[['today','Hoje'],['tomorrow','Amanhã'],['next3','3 dias'],['next7','7 dias'],['next15','15 dias'],['next30','30 dias'],['all','Todos os vencimentos']];
const reportDeadlineLabels:Record<string,string>={current:'Hoje ou a vencer',today:'Vence hoje',tomorrow:'Vence amanhã',later:'Após amanhã',overdue:'Vencido ou sem previsão'};
const groupField:Record<string,string>={status:'statusKey',priority:'priority',branch:'current_branch',line:'line',eta:'etaDay'};
const moduleDefaults=defaultTowerSettings.modules;
const matrixTabs=[
 {id:'summary',label:'Resumo',icon:LayoutList,columns:['priority','line','tractor','driver','distanceKm','volumes','rps'],highlights:['priority','distanceKm','volumes','totalGeneral']},
 {id:'deadlines',label:'Prazos',icon:CalendarDays,columns:[],highlights:[]},
 {id:'fleet',label:'Veículos e rota',icon:Truck,columns:['line','origin','destination','driver','tractor','trailer1','trailer2'],highlights:['line','driver','tractor','destination']},
 {id:'tracking',label:'Rastreamento',icon:MapPin,columns:['distanceKm','location','eta','observedAt','nextStop','arrivedAt','dock','waitMinutes','progress','actions'],highlights:['distanceKm','location','eta','observedAt']},
 {id:'documents',label:'Documentos',icon:FileText,columns:['docs','cte','rps','volumes','weight'],highlights:['docs','cte','rps','volumes']},
 {id:'all',label:'Todas as colunas',icon:Table2,columns:[],highlights:['priority','docs','volumes','totalGeneral']},
] as const;
type MatrixTab=typeof matrixTabs[number]['id'];
function UnloadingSource({title,description,count,scope,children}:{
 title:string;
 description:string;
 count:number|null;
 scope:string;
 children?:ReactNode;
}){
 const label=<>
  <strong className="tower-unloading-count">{count===null?'—':number(count)}</strong>
  {count!==null&&<span className="tower-sr-only">{count===1?'viagem':'viagens'} {scope}</span>}
  <span className="tower-unloading-label">
   <b>{title}</b>
   <small>{description}</small>
  </span>
 </>;
 return children
  ? <details className="tower-unloading-source">
     <summary className="tower-unloading-summary">{label}<ChevronDown size={16} aria-hidden="true"/></summary>
     {children}
    </details>
  : <div className="tower-unloading-source tower-unloading-summary">{label}</div>;
}
function normalizeSettings(saved?:Partial<TowerSettings>):TowerSettings{
 const result={...defaultTowerSettings,...saved,layoutVersion:4 as const};
 if(saved?.groupBy==='none'&&saved.layoutVersion!==4)result.groupBy='status';
 result.modules=[...new Set([...result.modules,...moduleDefaults])];
 result.hidden=result.hidden.filter(id=>id!=='totalGeneral');
 result.pinned=result.pinned.filter(id=>id!=='totalGeneral');
 if(result.pinned.includes('Viagem'))result.pinned=['trip','status'];
 result.rightPinned=[...result.rightPinned.filter(id=>id!=='totalGeneral'),...result.rightPinned.filter(id=>id==='totalGeneral')];
 return result;
}
function viewQuery(settings:TowerSettings){
 const query=new URLSearchParams(settings.query);
 if(!query.has('statuses')&&!query.has('filter')&&settings.defaultStatuses.length)query.set('statuses',settings.defaultStatuses.join(','));
 if(query.get('statuses')?.split(',').includes('distribution'))query.set('includeDistributed','true');
 query.delete('page');
 return query;
}
function periodQuery(period:string,query:URLSearchParams){
 for(const key of ['deadlineFrom','deadlineTo','deadlinePreset','displayDates'])query.delete(key);
 if(period==='range')return;
 query.set('deadlinePreset',period);
 const bounds=rangeForPreset(period);
 if(bounds){
  query.set('deadlineFrom',bounds[0]);
  query.set('deadlineTo',bounds[1]);
 }
}

export function TowerTable({transfer=false}:{transfer?:boolean}){
 const {user,dark,toggleTheme}=usePortal(),client=useQueryClient(),{toast}=useFeedback();
 const pref=user.preferences?.tower||{};
 const savedViews:View[]=pref.views||[];
 const views=[...defaults.map(view=>savedViews.find(saved=>saved.id===view.id)||view),
  ...savedViews.filter(view=>!defaults.some(builtin=>builtin.id===view.id))];
 const initial=views.find(view=>view.id===pref.defaultView)||views[0];
 const {views:previousViews,filters:previousFilters,defaultView,activeView,...previousSettings}=pref;
 const hasLegacySettings=!previousViews?.length&&(previousSettings.layoutVersion||previousSettings.order?.length||previousSettings.query);
 const [params,setParams]=useSearchParams();
 const [viewId,setViewId]=useState(initial.id);
 const [settings,setSettings]=useState(()=>normalizeSettings(hasLegacySettings?previousSettings:initial.settings));
 const [ready,setReady]=useState(false),[full,setFull]=useState(false),[saving,setSaving]=useState(false);
 const [customize,setCustomize]=useState(false),[savedOpen,setSavedOpen]=useState(false),[advanced,setAdvanced]=useState(false);
 const [datesOpen,setDatesOpen]=useState(false),[exportOpen,setExportOpen]=useState(false),[manage,setManage]=useState<ViewAction|null>(null);
 const [tripDetail,showTrip]=useState(''),[selection,select]=useState<Row|null>(null),[collapsedGroups,setCollapsedGroups]=useState<string[]>([]);
 const [drawer,openDrawer]=useState<{query:URLSearchParams;title:string}|null>(null);
 const [search,setSearch]=useState(params.get('q')||'');
 const [tripLayout,setTripLayout]=useState<'management'|'table'>('management');
 const showManagement=tripLayout==='management'&&settings.mode!=='monitor';
 const [matrixTab,setMatrixTab]=useState<MatrixTab>('summary');
 const matrixId=useId(),relationId=matrixId+'-relacao',filtersId=matrixId+'-filtros';
 const matrixPanel=useRef<HTMLDivElement>(null),pageNavigation=useRef(false);
 const selectMatrixTab=(tab:MatrixTab)=>{
  setMatrixTab(tab);
  matrixPanel.current?.querySelector('.op-table-scroll')?.scrollTo({left:0});
 };
 const navigateMatrixTabs=(event:KeyboardEvent<HTMLButtonElement>,index:number)=>{
  const last=matrixTabs.length-1;
  const target=event.key==='Home'?0:event.key==='End'?last:event.key==='ArrowRight'?(index+1)%(last+1):event.key==='ArrowLeft'?(index+last)%(last+1):undefined;
  if(target===undefined)return;
  event.preventDefault();
  const tab=matrixTabs[target];
  selectMatrixTab(tab.id);
  document.getElementById(matrixId+'-'+tab.id)?.focus();
 };
 const container=useRef<HTMLDivElement>(null),pendingSave=useRef(false);
 const active=views.find(view=>view.id===viewId)||initial;

 useEffect(()=>{
  if(!params.size)setParams(viewQuery(settings),{replace:true});
  setReady(true);
 },[]);
 const urlSearch=params.get('q')||'';
 useEffect(()=>setSearch(urlSearch),[urlSearch]);
 useEffect(()=>{
  if(search===urlSearch)return;
  const timer=setTimeout(()=>setParams(current=>{
   const next=new URLSearchParams(current);
   next.delete('page');
   if(search.trim())next.set('q',search.trim());else next.delete('q');
   return next;
  },{replace:true}),300);
  return ()=>clearTimeout(timer);
 },[search,urlSearch,setParams]);
 useEffect(()=>{
  const changed=()=>setFull(document.fullscreenElement===container.current);
  document.addEventListener('fullscreenchange',changed);
  return ()=>document.removeEventListener('fullscreenchange',changed);
 },[]);
 useEffect(()=>setCollapsedGroups([]),[settings.groupBy]);

 const p=new URLSearchParams(params);
 p.set('importScope','latest');
 const period=p.get('deadlinePreset')||(p.has('deadlineFrom')?'custom':settings.defaultPeriod);
 if(period!=='custom'&&period!=='specific'&&period!=='all')periodQuery(period,p);
 else if(!p.has('deadlinePreset')&&period==='all')p.set('deadlinePreset','all');
 if(transfer){p.delete('statuses');p.set('filter','transfer');}
 if(!p.has('horizon'))p.set('horizon','7');
 for(const [key,value] of Object.entries({sort:settings.sort,pageSize:String(settings.pageSize),groupBy:settings.groupBy})){
  if(!p.has(key)||key==='groupBy')p.set(key,value);
 }
 const query=p.toString(),q=useRead('trips?'+query,ready,settings.refreshSeconds*1000);
 const unit=p.get('mode')||'docs',unitLabel=towerUnits.find(([id])=>id===unit)?.[1]||'Documentos';
 const specific=specificDays(p.get('displayDates'));
 const selectedStatuses=(p.get('statuses')||'').split(',').filter(Boolean);
 const fecDistribution=!transfer&&p.get('includeDistributed')==='true'&&/\bFEC\b/i.test(p.get('distributedOrigin')||'')&&
  (p.get('statuses')==='distribution'||(!selectedStatuses.length&&p.get('filter')==='distribution'));
 const update=(patch:Record<string,string>)=>setParams(current=>{
  const next=new URLSearchParams(current);
  if(!Object.hasOwn(patch,'page'))next.delete('page');
  for(const [key,value] of Object.entries(patch)){if(value)next.set(key,value);else next.delete(key);}
  return next;
 },{replace:true});
 const setPeriod=(value:string)=>{
  const next=new URLSearchParams(params);
  next.delete('page');
  periodQuery(value,next);
  selectMatrixTab('deadlines');
  setParams(next,{replace:true});
 };
 const isSelected=(key:string)=>key==='critical'?p.get('critical')==='true'
  :key==='all'?!selectedStatuses.length&&!p.get('critical')&&!p.get('filter')
  :selectedStatuses.includes(key)||p.get('filter')===key;
 const toggleStatus=(key:string)=>{
  if(key==='all'){update({statuses:'',filter:'',critical:''});return;}
  if(key==='critical'){update({critical:isSelected(key)?'':'true'});return;}
  if(transfer)return;
  update({statuses:(isSelected(key)?selectedStatuses.filter(id=>id!==key):[...selectedStatuses,key]).join(','),filter:'',
   ...(key==='distribution'&&!isSelected(key)?{includeDistributed:'true'}:{})});
 };
 const loadView=(view:View)=>{
  const next=normalizeSettings(view.settings);
  setViewId(view.id);
  setSettings(next);
  setParams(viewQuery(next),{replace:true});
  setSavedOpen(false);
 };
 const settingsPatch=(patch:Partial<TowerSettings>)=>setSettings(current=>({...current,...patch}));
 async function persistView(next:TowerSettings,id:string,name:string,makeDefault:boolean,storedQuery:string,remove=false){
  if(pendingSave.current)return false;
  pendingSave.current=true;
  setSaving(true);
  try{
   const current=client.getQueryData<Row>(['account'])?.user.preferences?.tower||pref;
   const previous:View[]=current.views||[];
   const entry={id,name,settings:{...next,query:storedQuery}};
   const result=previous.filter(view=>view.id!==id);
   if(!remove)result.push(entry);
   const defaultView=makeDefault?id:remove&&current.defaultView===id?'operational':current.defaultView||'operational';
   const preferences=await save('/account/preferences',{tower:{...current,views:result,defaultView,activeView:remove?'operational':id}});
   client.setQueryData(['account'],(account:Row)=>account?{...account,user:{...account.user,preferences}}:account);
   if(remove)loadView(views.find(view=>view.id==='operational')||views[0]);
   else {setViewId(id);setSettings(entry.settings);}
   toast(remove?'Visualização excluída.':'Visualização salva na sua conta.');
   return true;
  }catch(error){toast((error as Error).message,true);return false;}
  finally{pendingSave.current=false;setSaving(false);}
 }
 const toggleFullscreen=async(force=false)=>{
  try{
   if(full&&!force)await document.exitFullscreen();
   else if(!full)await container.current?.requestFullscreen();
  }catch{toast('O navegador não permitiu a tela cheia.',true);}
 };
 const setMode=(mode:TowerSettings['mode'])=>{
  settingsPatch({mode});
  if(mode==='monitor')void toggleFullscreen(true);
  else if(full)void toggleFullscreen();
 };
 function openDocuments(label:string,slice:DeadlineSlice={},mode=unit,row?:Row){
  const source=new URLSearchParams(p);
  source.delete('page');
  if(row)source.set('trip',row.trip);
  const filter=new URLSearchParams({tripQuery:source.toString(),filter:'open',horizon:p.get('horizon')||'7',
   deadlineMode:p.get('deadlineMode')||'updated',...slice});
  if(fecDistribution)filter.set('status','Distribuído');
  if(mode==='cte'||mode==='rps')filter.set('measureType',mode==='cte'?'CT-e':'RPS');
  if(mode==='scheduled'||mode==='critical')filter.set('measureFilter',mode);
  openDrawer({query:filter,title:row?'Viagem '+row.trip+' · '+label:label});
 }
 const d=q.data,configuredDates=d?dateColumns(d,period,settings,specific,unit):[];
 const fecDates=d&&fecDistribution?dateColumns(d,period,{...settings,dateGrouping:'day'},specific,'docs').map(column=>column.id):undefined;
 const fecLoads=d&&fecDates?fecDates.map(date=>deadlineLoad(d.totals,date)).filter(load=>load.docs||load.volumes):[];
 const resultPage=d?.page??1;
 const resultPageCount=d?Math.max(1,Math.ceil(d.total/d.pageSize)):1;
 useEffect(()=>{
  if(!d||q.isFetching)return;
  if(resultPage>resultPageCount){
   setParams(current=>{
    const next=new URLSearchParams(current);
    if(resultPageCount===1)next.delete('page');else next.set('page',String(resultPageCount));
    return next;
   },{replace:true});
   return;
  }
  if(!pageNavigation.current)return;
  pageNavigation.current=false;
  const relation=document.getElementById(relationId);
  relation?.focus({preventScroll:true});
  relation?.scrollIntoView({block:'start'});
 },[d,q.isFetching,relationId,resultPage,resultPageCount,setParams]);
 const goToPage=(page:number)=>{
  pageNavigation.current=true;
  update({page:String(page)});
 };
 const weekendSummary=d&&matrixTab==='summary'&&period==='range'&&weekday(d.day)>=5&&settings.dateGrouping==='day';
 const currentDates:DateColumn[]=weekendSummary?planningDays(d.day).filter(day=>configuredDates.some(column=>column.id===day.date)).map(({date,label,offset})=>({
  id:date,label:label+' '+shortDay(date),days:[date],tone:offset===0?'today':offset===1?'tomorrow':undefined,
 })):configuredDates;
 const pastColumns=currentDates.some(date=>date.tone==='past');
 const beforeVisible=settings.showBeforeAfter&&period!=='all'&&period!=='specific'&&(!settings.showOverdue?false:d?.window?.from!==d?.day);
 const dateDefinitions:DateColumn[]=[
  ...(!pastColumns&&!beforeVisible&&settings.showOverdue?[{id:'overdue',label:'Vencidos',days:[],tone:'past' as const}]:[]),
  ...currentDates,
 ];
 const groupName='Prazos · '+unitLabel;
 const valueButton=(value:number,action:()=>void)=>
  value===0?<span className="tower-zero" aria-label="0">{settings.hideZeroValues?'—':'0'}</span>
  :<button type="button" className="text-button tower-cell-link" onClick={action}>{number(value)}</button>;
 const deadlineColumn=(id:string,label:string,slice:DeadlineSlice,days:string[]=[],tone='future'):OperationalColumn=>({
  id,label,group:groupName,className:'deadline-'+tone+' tower-deadline-cell',numeric:true,width:84,
  value:row=>dateValue(row,id,unit,d?.day,days),
  cell:row=>valueButton(dateValue(row,id,unit,d?.day,days),()=>openDocuments(label,slice,unit,row)),
 });
 const columns:OperationalColumn[]=[
  {id:'trip',label:'Viagem',sort:'trip',cell:row=><div className="tower-trip-signals"><button type="button" className="text-button tower-trip-link" onClick={()=>showTrip(row.trip)}>{row.trip}</button>
   <TripDocumentSignals row={row} open={(label,filter)=>openDocuments(label,filter,'docs',row)}/>
  </div>},
  {id:'status',label:'Status',sort:'status',cell:row=><StatusBadge row={row} compact/>},
  {id:'priority',label:'Prioridade',sort:'priority',cell:row=><span title={(row.reasons||[]).join(' · ')} className={'ct-priority '+row.priority}>{row.priority}</span>},
  ...[['line','Linha de viagem'],['origin','Filial de origem'],['destination','Filial de destino'],['driver','Motorista'],['tractor','Cavalo'],['trailer1','Carreta 1'],['trailer2','Carreta 2']]
   .map(([id,label])=>({id,label,sort:id,total:['tractor','trailer1','trailer2'].includes(id)})),
  ...[['docs','Documentos'],['cte','CT-es'],['rps','RPS'],['volumes','Volumes'],['weight','Peso (kg)']]
   .map(([id,label])=>({id,label,sort:id,numeric:true,cell:id==='weight'?undefined:(row:Row)=><>
    {valueButton(row[id],()=>openDocuments(label,{},id,row))}
    {id==='volumes'&&settings.hidden.includes('progress')&&row.statusKey==='unloading'&&<UnloadingProgress row={row}/>}
   </>})),
  {id:'distanceKm',label:'Km até SSA',sort:'distanceKm',className:'numeric',cell:row=><FinalDistanceCell row={row}/>},
  {id:'location',label:'Localização',cell:row=><LocationCell row={row}/>},
  {id:'eta',label:'Previsão de chegada',sort:'eta',cell:row=><ArrivalCell row={row}/>},
  {id:'observedAt',label:'Última posição',sort:'observedAt',cell:row=><span className={row.gpsStale?'tower-stale':''}>{stamp(row.observedAt)}{row.gpsStale&&row.observedAt?' · desatualizada':''}</span>},
  {id:'nextStop',label:'Próxima parada'},
  {id:'arrivedAt',label:'Chegada efetiva',cell:row=>stamp(row.arrivedAt)},{id:'dock',label:'Doca'},
  {id:'waitMinutes',label:'Tempo no pátio',sort:'waitMinutes',cell:row=>row.waitMinutes==null?'—':number(row.waitMinutes)+' min'},
  {id:'progress',label:'Progresso físico',cell:row=><UnloadingProgress row={row}/>},
  {id:'actions',label:'Ações',cell:row=><button type="button" className="text-button" onClick={()=>select(row)}>Operar viagem</button>},
  ...dateDefinitions.map(date=>deadlineColumn(date.id,date.label,date.id==='overdue'?{bucket:'overdue'}:{sliceDates:date.days.join(',')},date.days,date.tone)),
  deadlineColumn('before','Antes do período',{sliceTo:d?.window?.from?offsetDay(d.window.from,-1):''}),
  deadlineColumn('after','Após o período',{sliceFrom:d?.window?.to?offsetDay(d.window.to,1):''}),
  deadlineColumn('none','Sem prazo',{bucket:'none'},[],'none'),
  {id:'totalGeneral',label:'Total Geral',sort:'totalGeneral',numeric:true,className:'tower-grand-total',
   cell:row=>valueButton(row.totalGeneral,()=>openDocuments('Total Geral',{},unit,row))},
 ];
 const columnIds=new Set(columns.map(c=>c.id));
 const dateIds=currentDates.map(date=>date.id);
 const order=[...new Set([...settings.order.flatMap(id=>id==='dates'?dateIds:[id]),
  ...defaultTowerSettings.order.flatMap(id=>id==='dates'?dateIds:[id]),...columnIds])]
  .filter(id=>columnIds.has(id)&&id!=='totalGeneral').concat('totalGeneral');
 const hidden=[...new Set([...settings.hidden,
  ...(!beforeVisible?['before']:[]),
  ...(!settings.showBeforeAfter||period==='all'||period==='specific'?['after']:[]),
  ...(!settings.showNoDeadline?['none']:[])])].filter(id=>id!=='totalGeneral'&&!(weekendSummary&&dateIds.includes(id)));
 const left=settings.pinned.filter(id=>!hidden.includes(id)&&columnIds.has(id));
 const right=settings.rightPinned.filter(id=>!hidden.includes(id)&&columnIds.has(id)&&!left.includes(id));
 const visible=[...left,...order.filter(id=>!hidden.includes(id)&&!left.includes(id)&&!right.includes(id)),...right];
 const deadlines=columns.filter(column=>column.group===groupName&&!hidden.includes(column.id)).map(column=>column.id);
 const urgentDates=dateDefinitions.filter(date=>date.tone==='today'||date.tone==='tomorrow').map(date=>date.id);
 const summaryDates=weekendSummary?['overdue',...currentDates.map(date=>date.id)]:[...new Set(['overdue',...urgentDates,...deadlines.filter(id=>!['before','after','none'].includes(id))])]
  .filter(id=>deadlines.includes(id)).slice(0,period==='range'?3:undefined);
 const activeTab=matrixTabs.find(tab=>tab.id===matrixTab)!;
 const tabColumns=new Set<string>(['trip','status','totalGeneral',...activeTab.columns,
  ...(matrixTab==='summary'?summaryDates:matrixTab==='deadlines'?deadlines:[])]);
 const matrixHidden=matrixTab==='all'?hidden:columns.filter(column=>hidden.includes(column.id)||!tabColumns.has(column.id)).map(column=>column.id);
 const matrixHighlights=weekendSummary||matrixTab==='deadlines'?[...summaryDates,'totalGeneral']:[...activeTab.highlights];
 const exportReport=async(format:string)=>{
  try{
   setExportOpen(false);
   await download('/ssa/reports/matrix',{...Object.fromEntries(p),format,columns:JSON.stringify(visible),
    widths:JSON.stringify(settings.widths),matrixDates:period==='all'?'':currentDates.flatMap(date=>date.days).join(','),
    matrixWeekends:String(settings.showWeekends),matrixSplitPast:'true'},
    'relacao-operacional-ssa.'+format);
  }catch(error){toast((error as Error).message,true);}
 };
 const flatten=(totals:Row)=>({...totals,...totals.matrix,
  ...Object.fromEntries(dateDefinitions.map(date=>[date.id,dateValue(totals,date.id,unit,d?.day,date.days)])),
  none:dateValue(totals,'none',unit,d?.day),
 });
 const grouped=new Map<string,OperationalGroup>();
 const groupKey=groupField[settings.groupBy];
 if(d&&groupKey){
  for(const row of d.items as Row[]){
   const id=String(row[groupKey]||'');
   if(!grouped.has(id)){
    const totals=d.groupSummary?.[id];
    const label=settings.groupBy==='status'?d.statusOptions.find((status:Row)=>status.key===id)?.label||row.status
     :settings.groupBy==='eta'&&id?dayLabel(id):id;
    grouped.set(id,{id,tone:settings.groupBy==='status'?row.statusColor:undefined,label:label||'Informação indisponível',rows:[],count:totals?.trips||0,
     docs:totals?.docs||0,volumes:totals?.volumes||0,totalGeneral:totals?.totalGeneral,
     cte:totals?.cte,rps:totals?.rps,tractor:totals?.tractor,trailer1:totals?.trailer1,trailer2:totals?.trailer2,
     totals:totals?flatten(totals):undefined});
   }
   grouped.get(id)!.rows.push(row);
  }
 }
 const advancedCount=Object.keys(filterLabels).filter(key=>key!=='q'&&key!=='filter'&&params.has(key)).length;
 const chips=Object.entries(filterLabels).filter(([key])=>params.has(key)&&!(transfer&&key==='filter'));
 const applySettings=async(next:TowerSettings,store:boolean)=>{
  const updated=new URLSearchParams(params);
  updated.delete('page');
  if(next.sort!==settings.sort)updated.delete('sort');
  if(next.pageSize!==settings.pageSize)updated.delete('pageSize');
  if(next.defaultPeriod!==settings.defaultPeriod)periodQuery(next.defaultPeriod,updated);
  if(store&&!await persistView(next,viewId,active.name,false,updated.toString()))return;
  if(!store)setSettings(next);
  setParams(updated,{replace:true});
  setCustomize(false);
 };
 const [workspace,setWorkspace]=useState<'overview'|'trips'>('trips');
 const overview=workspace==='overview'||settings.mode==='monitor';
 const trips=workspace==='trips'||settings.mode==='monitor';
 const [actionsOpen,setActionsOpen]=useState(false);
 const metrics=d ? <TowerMetrics data={d} settings={settings} unitLabel={unitLabel}/> : q.isPending && <div className="tower-overview-loading" role="status" aria-label="Carregando indicadores"><div className="skeleton"/></div>;
 const analytical=settings.mode==='analytical';
 const toggleModule=(id:typeof settings.modules[number])=>settingsPatch({collapsedModules:settings.collapsedModules.includes(id)?settings.collapsedModules.filter(item=>item!==id):[...settings.collapsedModules,id]});
 const charts=d&&analytical&&settings.modules.some(id=>id!=='status'&&!settings.hiddenModules.includes(id))&&<TowerAnalytics data={d} settings={settings} period={period} specific={specific} unitLabel={unitLabel} open={openDocuments} collapse={toggleModule}/>;
 const resultShortcut=<div className="tower-result-shortcut">
  <span role="status">{d?(d.total===0?'Nenhuma viagem encontrada':number(d.total)+(d.total===1?' viagem encontrada':' viagens encontradas'))
   :q.isError?'Consulta indisponível':'Buscando viagens…'}</span>
  {d&&<a href={'#'+relationId}>Ir para a relação de viagens <ArrowDown size={15} aria-hidden="true"/></a>}
 </div>;
  return <div ref={container} className={'tower-workspace tower-redesign tower-mode-'+settings.mode+(full?' tower-fullscreen':'')}>
  <header className="tower-header">
    <div className="tower-title-block"><h1>{transfer?'Mercadorias em transferência':'Torre de controle'}</h1>
     <p>{q.dataUpdatedAt?'Consulta atualizada em '+stamp(new Date(q.dataUpdatedAt).toISOString()):'Consultando viagens da operação…'}</p></div>
   <div className="tower-header-actions">
    <Button variant="secondary" busy={q.isFetching} onClick={()=>void q.refetch()}>{!q.isFetching&&<RefreshCw size={14}/>}Atualizar</Button>
    <Button variant="secondary" aria-expanded={actionsOpen} aria-controls={matrixId+'-actions'} onClick={()=>setActionsOpen(!actionsOpen)}><Ellipsis size={16}/>Mais ações</Button>
    <div id={matrixId+'-actions'} className="tower-extra-actions" hidden={!actionsOpen}>
    <Link className="btn secondary" to={root+'distribuicao'}>Entregas por motorista</Link>
    <Field label="Modo da torre"><select value={settings.mode} onChange={e=>setMode(e.target.value as TowerSettings['mode'])}><option value="operational">Operacional</option><option value="analytical">Analítico</option><option value="monitor">Monitoramento</option></select></Field><Access user={user} action="export"><Button variant="secondary" onClick={()=>setExportOpen(true)}><FileDown size={14}/>Exportar</Button></Access>
    <Button variant="secondary" onClick={()=>setSavedOpen(true)}><Star size={14}/>Consultas salvas</Button>
    <Button onClick={()=>setCustomize(true)}><Settings2 size={14}/>Personalizar visualização</Button>
    <Button variant="secondary" aria-label={full?'Sair da tela cheia':'Tela cheia'} title={full?'Sair da tela cheia':'Tela cheia'} onClick={()=>void toggleFullscreen()}>{full?<Minimize size={15}/>:<Maximize size={15}/>}</Button>
    {toggleTheme&&<Button variant="secondary" aria-label={dark?'Usar tema claro':'Usar tema escuro'} title={dark?'Usar tema claro':'Usar tema escuro'} onClick={toggleTheme}>{dark?<Sun size={15}/>:<Moon size={15}/>}</Button>}
    </div>
   </div>
  </header>
  {settings.mode!=='monitor'&&<nav className="tower-switch" aria-label="Áreas da torre">
   <button aria-pressed={overview} onClick={()=>setWorkspace('overview')}><LayoutList size={16}/>Painel operacional</button>
   <button aria-pressed={trips} onClick={()=>setWorkspace('trips')}><Truck size={16}/>Consulta de viagens</button>
  </nav>}
  {overview&&<>
   <div className="tower-dashboard-pair">
    <TowerCriticality data={d}/>
    <TowerDeadlines data={d} settings={settings} open={openDocuments}/>
   </div>
   <section className="tower-fleet-panel"><h2>Indicadores da operação</h2>{metrics}</section>
   {charts}
  </>}
  {trips&&settings.mode!=='monitor'&&<section id={filtersId} tabIndex={-1} className="tower-filters tower-filter-panel" aria-label="Filtros operacionais">
   <div className="trip-query-top"><h2>Localizar viagens</h2><button type="button" onClick={()=>setSavedOpen(true)}><Star size={14}/>Consultas salvas</button></div>
   <form className="tower-filterbar" role="search" aria-label="Buscar na Torre" onSubmit={event=>{
    event.preventDefault();
    update({q:search.trim()});
   }}>
    <label className="field tower-trip-search">Buscar viagem, placa ou motorista
     <span><Search size={17} aria-hidden="true"/><input type="search" maxLength={150} value={search} onChange={e=>setSearch(e.target.value)}
      onKeyDown={e=>{if(e.key==='Escape'){setSearch('');update({q:''});}}}
      placeholder="Número da viagem, placa ou nome"/></span>
    </label>
    <div className="tower-filter-actions">
     <Button type="submit">Buscar</Button>
     <Button type="button" variant="secondary" aria-expanded={advanced}
      aria-controls={advanced?matrixId+'-advanced':undefined} onClick={()=>setAdvanced(!advanced)}>
      <Filter size={14}/>Filtros avançados{advancedCount>0?' ('+advancedCount+')':''}
     </Button>
    </div>
   </form>
   {advanced&&<><AdvancedTowerFilters id={matrixId+'-advanced'} params={p} update={update} data={d} transfer={transfer}/>{resultShortcut}</>}
   {!transfer&&d&&!settings.hiddenModules.includes('status')&&<section className="tower-filter-stages" aria-label="Situação das viagens">
    <h3>Situação das viagens</h3>
    <TowerStatusFilters data={d} settings={settings} selected={isSelected} toggle={toggleStatus} compact/>
   </section>}
   <section className="tower-query-options" aria-label="Período e contagem">
    <h3>Período e contagem</h3>
    <div className="tower-query-fields">
    <Field label="Horizonte de prazos"><select value={period==='range'?'next'+p.get('horizon'):period} onChange={e=>e.target.value==='custom'||e.target.value==='specific'?setDatesOpen(true):setPeriod(e.target.value)}>
     {!['range','custom','specific',...horizonOptions.map(([value])=>value)].includes(period)&&<option value={period}>Período salvo</option>}
     {horizonOptions.map(([value,label])=><option key={value} value={value}>{label}</option>)}<option value="custom">Período personalizado</option><option value="specific">Datas específicas</option>
    </select></Field>
    <Field label="Contar por"><select value={unit} onChange={e=>update({mode:e.target.value})}>{towerUnits.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></Field>
    <Field label="Referência dos prazos"><select value={p.get('deadlineMode')||'updated'} onChange={e=>update({deadlineMode:e.target.value})}>
     <option value="updated">Prazo atualizado</option><option value="original">Prazo original</option><option value="comparison">Original e atualizado</option>
    </select></Field>
    </div>
    {(period==='custom'||period==='specific')&&<button type="button" className="text-button tower-edit-dates" onClick={()=>setDatesOpen(true)}>Editar datas</button>}
   </section>
   <div className="tower-filter-chips">
    {chips.map(([key,label])=>{
     const value=params.get(key);
     const display=(key==='reportDeadline'&&value?reportDeadlineLabels[value]:undefined)
      ||d?.statusOptions.find((status:Row)=>status.key===value)?.label||trackingOptions.find(([id])=>id===value)?.[1]||value;
     const text=value==='true'?label:label+': '+display;
     return <button type="button" key={key} aria-label={'Remover '+text}
      onClick={()=>{if(key==='q')setSearch('');update(key==='includeDistributed'?{includeDistributed:'',distributedOrigin:'',statuses:selectedStatuses.filter(id=>id!=='distribution').join(',')}:{[key]:''});}}>
      {text}<X size={12} aria-hidden="true"/></button>;
    })}
    {selectedStatuses.map(key=><button type="button" key={key} aria-label={'Remover situação '+(d?.statusOptions.find((status:Row)=>status.key===key)?.label||key)}
     onClick={()=>toggleStatus(key)}>{d?.statusOptions.find((status:Row)=>status.key===key)?.label||key}<X size={12}/></button>)}
    {isSelected('critical')&&<button type="button" onClick={()=>toggleStatus('critical')}>Críticas<X size={12}/></button>}
    {(chips.length>0||selectedStatuses.length>0||isSelected('critical'))&&<button type="button" className="tower-clear" onClick={()=>{
     setSearch('');update(Object.fromEntries([...Object.keys(filterLabels),'statuses','critical'].map(key=>[key,''])));
    }}>Limpar filtros</button>}
   </div>
   {!advanced&&resultShortcut}
  </section>}
  {trips&&!transfer&&settings.mode!=='monitor'&&<section className="tower-fec-planning" aria-label="Programação FEC para SSA">
   <div className="tower-fec-heading">
    <div><h3>Distribuído · FEC → SSA</h3><small>Aguardando início da transferência</small></div>
    <Button type="button" variant="secondary" aria-pressed={fecDistribution} onClick={()=>update(fecDistribution
     ?{statuses:'',filter:'',includeDistributed:'',distributedOrigin:''}
     :{statuses:'distribution',filter:'',includeDistributed:'true',distributedOrigin:'FEC'})}>
     <Filter size={14} aria-hidden="true"/>Somente distribuídos da FEC
    </Button>
   </div>
   {fecDistribution&&<details open><summary>Documentos e volumes por vencimento</summary>
    <Result q={q}>{()=><DeadlineLoadTable loads={fecLoads} label="Distribuídos da FEC por vencimento"
     onOpen={date=>openDocuments('Distribuído · FEC → SSA · '+dayLabel(date),{sliceDates:date},'docs')}/>}</Result>
   </details>}
  </section>}
  {d?.unloadingSources&&<section className="tower-unloading-sources" aria-label="Fontes do descarregamento">
   <UnloadingSource title="Descargas informadas pelo Benner"
    description={d.bennerPublication?'Último lote · '+stamp(d.bennerPublication.referenceAt):'Sem lote publicado'}
    count={d.bennerPublication?d.unloadingSources.bennerTrips.length:null} scope="na consulta">
    {d.unloadingSources.bennerTrips.length>0?<ul className="tower-unloading-trips" role="list">
     {d.unloadingSources.bennerTrips.map((trip:string)=><li key={trip}>
      <button type="button" onClick={()=>showTrip(trip)}>{trip}</button>
     </li>)}
    </ul>:null}
   </UnloadingSource>
   <UnloadingSource title="Descargas iniciadas no portal" description="Em andamento ou pausadas em SSA"
    count={d.unloadingSources.portalTrips.length} scope="na filial">
    {d.unloadingSources.portalTrips.length>0?<ul className="tower-unloading-trips tower-unloading-trips-portal" role="list">
     {d.unloadingSources.portalTrips.map((row:Row)=><li key={row.trip}>
      <button type="button" onClick={()=>showTrip(row.trip)}>
       <span>{row.trip}<small>{row.paused?'Pausada':'Em andamento'} · {stamp(row.startedAt)}</small></span>
       <ChevronRight size={14} aria-hidden="true"/>
      </button>
     </li>)}
    </ul>:null}
   </UnloadingSource>
  </section>}
  {trips&&settings.mode!=='monitor'&&d&&<ManagementSummary data={d} critical={isSelected('critical')} toggleCritical={()=>toggleStatus('critical')}/>}
  {(trips||q.isError)&&<Result q={q}>{data=><section id={relationId} tabIndex={-1} className="tower-relation tower-matrix" aria-label="Relação operacional de viagens">
   {data.reconciliation?.apisul?.stale&&<p className="ssa-source stale" role="status">
    {data.reconciliation.apisul.label}
    {data.reconciliation.snapshotAt&&' · Última captura válida: '+stamp(data.reconciliation.snapshotAt)}
   </p>}
   <div className="tower-matrix-head">
    <div><h2>{showManagement?'Carteira de viagens':'Relação de viagens'}</h2><span>{data.items.length===data.total?number(data.total)+' viagens':number(data.items.length)+' de '+number(data.total)+' viagens'} · {dayLabel(data.day)}</span></div>
    {settings.mode!=='monitor'&&<div className="tower-matrix-tools">
     {showManagement&&<Field label="Ordenar viagens"><select value={p.get('sort')||settings.sort} onChange={e=>update({sort:e.target.value,page:''})}>
      {!['priority','status','trip','eta','-docs'].includes(p.get('sort')||settings.sort)&&<option value={p.get('sort')||settings.sort}>Ordenação atual</option>}
      <option value="priority">Prioridade</option><option value="status">Etapa</option><option value="trip">Número da viagem</option><option value="eta">Previsão de chegada</option><option value="-docs">Mais documentos</option>
     </select></Field>}
     {!showManagement&&<>
      <Field label="Agrupamento"><select value={settings.groupBy} onChange={e=>{settingsPatch({groupBy:e.target.value as TowerSettings['groupBy']});update({page:''});}}>{towerGroupOptions.map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></Field>
      <Button variant="secondary" onClick={()=>setDatesOpen(true)}><CalendarDays size={14}/>Colunas de datas</Button>
     </>}
     <Button type="button" variant="secondary" onClick={()=>setTripLayout(showManagement?'table':'management')}>
      {showManagement?<><Table2 size={15}/>Tabela</>:<><FileText size={15}/>Voltar à carteira</>}
     </Button>
    </div>}
   </div>
   {showManagement?<ManagementList rows={data.items} planningDates={fecDates} openTrip={showTrip} openDocuments={(row,label,slice)=>openDocuments(label,slice,'docs',row)}/>:<>
   <div className="tower-matrix-tabs" role="tablist" aria-label="Colunas da relação de viagens">
    {matrixTabs.map(({id,label,icon:Icon},index)=><button key={id} type="button" role="tab" id={matrixId+'-'+id}
     aria-selected={matrixTab===id} aria-controls={matrixId+'-panel'} tabIndex={matrixTab===id?0:-1}
     onClick={()=>selectMatrixTab(id)} onKeyDown={event=>navigateMatrixTabs(event,index)}><Icon size={15} aria-hidden="true"/>{label}</button>)}
   </div>
   <div ref={matrixPanel} role="tabpanel" id={matrixId+'-panel'} aria-labelledby={matrixId+'-'+matrixTab}>
   <OperationalTable rows={data.items} columns={columns} persistSettings={false} rowTone={row=>row.statusColor||'#64748B'}
    configuration={{...settings,hidden:matrixHidden,order,pinned:left,rightPinned:right}}
    onConfiguration={next=>settingsPatch({widths:next.widths,order:next.order,pinned:[...next.pinned,...settings.pinned.filter(id=>!left.includes(id))],
     rightPinned:[...next.rightPinned,...settings.rightPinned.filter(id=>!right.includes(id))]})}
    sort={p.get('sort')||settings.sort} onSort={sort=>update({sort})} totals={flatten(data.totals)} pageTotals={flatten(data.pageTotals)}
    showPageTotals={settings.pageTotals&&(!settings.queryTotals||data.total>data.items.length)} showQueryTotals={settings.queryTotals}
    grouping={groupKey?{groups:[...grouped.values()],collapsed:collapsedGroups,onToggle:id=>setCollapsedGroups(old=>old.includes(id)?old.filter(value=>value!==id):[...old,id])}:undefined}
    mobilePrimaryCell={row=>columns[0].cell!(row)} mobileHighlights={matrixHighlights}
    mobileTotals={<div className="tower-mobile-totals">
     {settings.pageTotals&&(!settings.queryTotals||data.total>data.items.length)&&<div>Total desta página <strong>{number(data.pageTotals.totalGeneral)}</strong><small>{number(data.pageTotals.trips)} viagens</small></div>}
     {settings.queryTotals&&<div>Total geral da consulta <strong>{number(data.totals.totalGeneral)}</strong><small>{number(data.total)} viagens</small></div>}
    </div>}/>
   </div></>}
   {data.total>0&&data.page<=resultPageCount&&<div className="tower-page-footer">
    <span>{number((data.page-1)*data.pageSize+1)}–{number(Math.min(data.page*data.pageSize,data.total))} de {number(data.total)} viagens</span>
    {resultPageCount>1&&<nav className="tower-page-navigation" aria-label="Páginas de viagens">
     <Button type="button" variant="secondary" disabled={data.page<=1} onClick={()=>goToPage(data.page-1)}><ChevronLeft size={15} aria-hidden="true"/>Anterior</Button>
     <span>Página {number(data.page)} de {number(resultPageCount)}</span>
     <Button type="button" variant="secondary" disabled={data.page>=resultPageCount} onClick={()=>goToPage(data.page+1)}>Próxima<ChevronRight size={15} aria-hidden="true"/></Button>
    </nav>}
   </div>}
   <a className="tower-back-top" href={settings.mode==='monitor'?'#portal-main':'#'+filtersId}>
    {settings.mode==='monitor'?'Voltar ao topo':data.total?'Voltar aos filtros':'Ajustar filtros'}
   </a>
  </section>}</Result>}
  {datesOpen&&<TowerDateSettings params={p} update={update} settings={settings} onSettings={patch=>{settingsPatch(patch);selectMatrixTab('deadlines');}} onClose={()=>setDatesOpen(false)} day={d?.day}/>}
  {customize&&<TowerCustomization settings={settings} columns={columns} statuses={d?.statusOptions||[]} busy={saving}
   onClose={()=>setCustomize(false)} onApply={(next,store)=>void applySettings(next,store)}/>}
  {exportOpen&&<Modal title="Exportar relação operacional" onClose={()=>setExportOpen(false)}>
   <p>Inclui {number(d?.total??0)} viagens da consulta e todas as colunas habilitadas na personalização.</p>
   <div className="tower-dialog-actions"><Button disabled={!d} onClick={()=>void exportReport('xlsx')}>Excel (.xlsx)</Button>
    <Button variant="secondary" disabled={!d} onClick={()=>void exportReport('pdf')}>PDF</Button></div>
  </Modal>}
  {savedOpen&&<Modal title="Consultas salvas" onClose={()=>setSavedOpen(false)}>
   <div className="tower-saved-list">{views.map(view=><button type="button" key={view.id} aria-current={view.id===viewId?'true':undefined} onClick={()=>loadView(view)}>
    {view.name}{(pref.defaultView||'operational')===view.id&&<small>Padrão</small>}</button>)}</div>
   {!!pref.filters?.length&&<div className="tower-saved-list">{pref.filters.map((filter:Row)=><Link key={filter.name} to={root+(transfer?'transferencias':'torre')+'?'+filter.query} onClick={()=>setSavedOpen(false)}>{filter.name}</Link>)}</div>}
   <div className="tower-dialog-actions">
    {([['save','Salvar visualização'],['copy','Duplicar'],['rename','Renomear'],['delete','Excluir']] as const).map(([action,label])=>
     <Button key={action} variant={action==='save'?'':'secondary'} disabled={saving||action==='delete'&&!savedViews.some(view=>view.id===viewId)}
      onClick={()=>{setSavedOpen(false);setManage(action);}}>{label}</Button>)}
    <Button variant="secondary" busy={saving} onClick={()=>void persistView(settings,viewId,active.name,true,params.toString())}>Definir como padrão</Button>
   </div>
  </Modal>}
  {manage&&<Modal title={manage==='delete'?'Excluir visualização':manage==='copy'?'Duplicar visualização':manage==='rename'?'Renomear visualização':'Salvar visualização'} onClose={()=>setManage(null)}>
   <form className="tower-settings-form" onSubmit={async e=>{
    e.preventDefault();
    const values=new FormData(e.currentTarget),name=String(values.get('name')||active.name).trim();
    if(!name)return;
    const id=manage==='copy'||manage==='save'&&name!==active.name?uuid():viewId;
    const stored=new URLSearchParams(params);stored.delete('page');
    if(await persistView(settings,id,name,values.get('default')==='on',stored.toString(),manage==='delete'))setManage(null);
   }}>
    {manage==='delete'?<p>Excluir a visualização “{active.name}” da sua conta?</p>:<>
     <Field label="Nome da visualização"><input name="name" maxLength={80} required defaultValue={manage==='copy'?active.name+' — cópia':active.name}/></Field>
     <label className="tower-checkbox"><input name="default" type="checkbox" defaultChecked={pref.defaultView===viewId&&manage!=='copy'}/>Usar como visualização padrão</label>
    </>}
    <Button busy={saving}>{manage==='delete'?'Excluir visualização':'Salvar'}</Button>
   </form>
  </Modal>}
  {selection&&<TripActions trip={selection} close={()=>select(null)}/>}
  {drawer&&<DocumentDrawer {...drawer} close={()=>openDrawer(null)}/>}
  {tripDetail&&<TowerTripDrawer trip={tripDetail} query={query} close={()=>showTrip('')}/>}
 </div>;
}
