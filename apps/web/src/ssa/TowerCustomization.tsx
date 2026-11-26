import {useState} from 'react';
import {ArrowDown, ArrowUp, GripVertical, Pin} from 'lucide-react';
import {Button, Field, Modal} from '../ui';
import {defaultTowerSettings, towerMetrics, towerModuleNames, type TowerModule, type TowerSettings} from './TowerVisuals';
import type {OperationalColumn} from './OperationalTable';
import type {Row} from './common';

const tabs=['Visualização','Indicadores','Status','Colunas','Prazos e gráficos'];
const periods=[['range','7 dias'],['next3','3 dias'],['next7','7 dias a partir de hoje'],['next15','15 dias'],['next30','30 dias'],['today','Hoje'],['tomorrow','Amanhã'],['all','Todos os vencimentos']];
export const towerGroupOptions=[['none','Sem agrupamento'],['status','Status'],['priority','Prioridade'],['branch','Filial atual'],['line','Linha de viagem'],['eta','Data da previsão']];
type OrderKey='order'|'metrics'|'modules';

export function TowerCustomization({settings,columns,statuses,onClose,onApply,busy}:{
 settings:TowerSettings;columns:OperationalColumn[];statuses:Row[];onClose:()=>void;
 onApply:(s:TowerSettings,save:boolean)=>void;busy:boolean;
}){
 const [draft,setDraft]=useState(()=>structuredClone(settings));
 const [tab,setTab]=useState(0),[search,setSearch]=useState('');
 const [drag,setDrag]=useState<{id:string;list:OrderKey}>();
 const patch=(value:Partial<TowerSettings>)=>setDraft(current=>({...current,...value}));
 const toggle=(items:string[],id:string)=>items.includes(id)?items.filter(item=>item!==id):[...items,id];
 const statusKeys=new Set(statuses.filter(s=>s.kind==='status').map(s=>s.key));
 const byColumn=new Map(columns.map(c=>[c.id,c]));
 const dates=columns.filter(c=>/^\d{4}-|^(past:)?(week|month):/.test(c.id)).map(c=>c.id);
 const ordered=[...new Set([...draft.order.flatMap(id=>id==='dates'?dates:[id]),...byColumn.keys()])];
 const lists={order:ordered.filter(id=>byColumn.has(id)&&id!=='totalGeneral'),
  metrics:[...new Set([...draft.metrics,...Object.keys(towerMetrics)])],modules:draft.modules};

 const move=(list:OrderKey,id:string,to:number)=>{
  const ids=lists[list] as string[];
  const result=ids.filter(item=>item!==id);
  result.splice(Math.max(0,Math.min(to,result.length)),0,id);
  if(list==='metrics')patch({metrics:result.filter(item=>draft.metrics.includes(item))});
  if(list==='modules')patch({modules:result as TowerModule[]});
  if(list==='order')patch({order:[...result,...draft.order.filter(key=>!byColumn.has(key)&&key!=='totalGeneral'),'totalGeneral']});
 };
 const rowProps=(list:OrderKey,id:string)=>({
  onDragOver:(e:React.DragEvent)=>{if(drag?.list===list)e.preventDefault();},
  onDrop:(e:React.DragEvent)=>{e.preventDefault();if(drag?.list===list&&drag.id!==id)move(list,drag.id,(lists[list] as string[]).indexOf(id));setDrag(undefined);},
 });
 const controls=(list:OrderKey,id:string,label:string)=>{
  const ids=lists[list] as string[],index=ids.indexOf(id);
  return <>
   <span className="tower-drag-handle" draggable aria-hidden="true" title="Arrastar" onDragStart={e=>{e.dataTransfer.setData('text/plain',id);setDrag({id,list});}} onDragEnd={()=>setDrag(undefined)}><GripVertical size={14}/></span>
   <button type="button" disabled={index===0} aria-label={'Mover para cima '+label} onClick={()=>move(list,id,index-1)}><ArrowUp size={14}/></button>
   <button type="button" disabled={index===ids.length-1} aria-label={'Mover para baixo '+label} onClick={()=>move(list,id,index+1)}><ArrowDown size={14}/></button>
  </>;
 };
 const checkbox=(label:string,checked:boolean,onChange:(value:boolean)=>void)=><label className="tower-checkbox"><input type="checkbox" checked={checked} onChange={e=>onChange(e.target.checked)}/>{label}</label>;
 const check=(key:'stickyFooter'|'hideZeroValues'|'hideZeroMetrics'|'hideZero'|'showOverdue'|'hideEmptyDates'|'showWeekends'|'showNoDeadline'|'showBeforeAfter'|'pageTotals'|'queryTotals',label:string)=>
  checkbox(label,draft[key],value=>patch({[key]:value}));
 const select=(label:string,value:string,onChange:(value:string)=>void,options:string[][])=>
  <Field label={label}><select value={value} onChange={e=>onChange(e.target.value)}>{options.map(([id,name])=><option key={id} value={id}>{name}</option>)}</select></Field>;
 const sortOptions=columns.flatMap(column=>column.sort?[[column.sort,column.label+' ↑'],['-'+column.sort,column.label+' ↓']]:[]);
 const refreshValid=Number.isInteger(draft.refreshSeconds)&&draft.refreshSeconds>=10&&draft.refreshSeconds<=600;
 return <div className="op-drawer tower-customization tower-settings-drawer"><Modal title="Personalizar visualização" onClose={onClose}>
  <div className="tower-settings-tabs" aria-label="Seções de personalização">
   {tabs.map((label,i)=><button key={label} type="button" aria-pressed={i===tab} onClick={()=>setTab(i)}>{label}</button>)}
  </div>
  <div className="tower-settings-content">
   {tab===0&&<div className="tower-settings-form">
    {select('Densidade',draft.density,v=>patch({density:v as TowerSettings['density']}),[['ultra','Ultracompacta'],['compact','Compacta'],['normal','Normal'],['comfortable','Confortável'],['large','Grande']])}
    {select('Ordenação padrão',draft.sort,v=>patch({sort:v}),sortOptions.some(([id])=>id===draft.sort)?sortOptions:[[draft.sort,draft.sort],...sortOptions])}
    {select('Registros por página',String(draft.pageSize),v=>patch({pageSize:Number(v)}),[8,20,40,50,100,200].map(n=>[String(n),String(n)]))}
    {select('Agrupar viagens por',draft.groupBy,v=>patch({groupBy:v as TowerSettings['groupBy']}),towerGroupOptions)}
    <Field label="Atualização automática (segundos)"><input type="number" min={10} max={600} step={1} value={draft.refreshSeconds} onChange={e=>patch({refreshSeconds:Number(e.target.value)})}/></Field>
    <div className="tower-settings-checks">
     {checkbox('Fixar viagem e status',['trip','status'].every(id=>draft.pinned.includes(id)),enabled=>patch({pinned:enabled?['trip','status',...draft.pinned.filter(id=>!['trip','status'].includes(id)).slice(0,3)]:draft.pinned.filter(id=>!['trip','status'].includes(id)),rightPinned:draft.rightPinned.filter(id=>!['trip','status'].includes(id))}))}
     {checkbox('Fixar Total Geral',draft.rightPinned.includes('totalGeneral'),enabled=>patch({rightPinned:enabled?[...draft.rightPinned.filter(id=>id!=='totalGeneral').slice(0,2),'totalGeneral']:draft.rightPinned.filter(id=>id!=='totalGeneral')}))}
     {check('stickyFooter','Fixar rodapé')}
     {check('hideZeroValues','Ocultar valores zerados nas células')}
    </div>
   </div>}
   {tab===1&&<>
    {check('hideZeroMetrics','Ocultar indicadores com quantidade zero')}
    <div className="tower-custom-list">{lists.metrics.map(id=><div key={id} {...rowProps('metrics',id)}>
     {checkbox(towerMetrics[id]?.label||id,draft.metrics.includes(id),()=>patch({metrics:toggle(draft.metrics,id)}))}
     {controls('metrics',id,towerMetrics[id]?.label||id)}
    </div>)}</div>
   </>}
   {tab===2&&<>
    {check('hideZero','Ocultar situações com quantidade zero')}
    <p>Uma consulta padrão sem status selecionado inclui todas as situações disponíveis.</p>
    <div className="tower-status-settings" role="table" aria-label="Situações na Torre">
     <div role="row"><strong role="columnheader">Situação</strong><strong role="columnheader">Exibir</strong><strong role="columnheader">Consulta<br/>padrão</strong></div>
     {statuses.map(s=><div role="row" key={s.key}><span role="cell">{s.label}</span>
      <span role="cell"><input type="checkbox" aria-label={'Exibir '+s.label} checked={draft.indicators.includes(s.key)} onChange={()=>patch({indicators:toggle(draft.indicators,s.key)})}/></span>
      <span role="cell">{statusKeys.has(s.key)&&<input type="checkbox" aria-label={'Filtrar por padrão '+s.label} checked={draft.defaultStatuses.includes(s.key)} onChange={()=>patch({defaultStatuses:toggle(draft.defaultStatuses,s.key)})}/>}</span>
     </div>)}
    </div>
   </>}
   {tab===3&&<>
    <div className="tower-selection-actions"><Button variant="secondary" onClick={()=>patch({hidden:[],showBeforeAfter:true,showOverdue:true,showNoDeadline:true})}>Exibir todas</Button><Button variant="ghost" onClick={()=>{const {hidden,order,pinned,rightPinned,widths}=defaultTowerSettings;patch({hidden,order,pinned,rightPinned,widths});}}>Restaurar colunas</Button></div>
    <Field label="Buscar coluna"><input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></Field>
    <div className="tower-custom-list">{[...lists.order,'totalGeneral'].map(id=>{
     const column=byColumn.get(id);
     if(!column?.label.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR')))return null;
     const fixed=id==='totalGeneral';
     return <div key={id} {...rowProps('order',id)}>
      <label><input type="checkbox" checked={fixed||!draft.hidden.includes(id)} disabled={fixed} onChange={()=>patch({hidden:toggle(draft.hidden,id),...(id==='before'||id==='after'?{showBeforeAfter:true}:id==='none'?{showNoDeadline:true}:id==='overdue'?{showOverdue:true}:{})})}/>{column.label}</label>
      <input className="tower-width-input" aria-label={'Largura de '+column.label+' em pixels'} type="number" min={70} max={600} defaultValue={draft.widths[id]||column.width||140}
       key={id+'-'+(draft.widths[id]||0)} onBlur={e=>{const width=Math.min(600,Math.max(70,Math.round(Number(e.target.value)||140)));e.target.value=String(width);patch({widths:{...draft.widths,[id]:width}});}}/>
      {!fixed&&<>{controls('order',id,column.label)}<button type="button" aria-label={'Fixar à esquerda '+column.label} aria-pressed={draft.pinned.includes(id)} onClick={()=>patch({pinned:toggle(draft.pinned,id).slice(-5),rightPinned:draft.rightPinned.filter(key=>key!==id)})}><Pin size={14}/></button></>}
     </div>;
    })}</div>
   </>}
   {tab===4&&<>
    <div className="tower-settings-form">
     {select('Horizonte padrão',draft.defaultPeriod,v=>patch({defaultPeriod:v}),periods)}
     {select('Agrupar datas',draft.dateGrouping,v=>patch({dateGrouping:v as TowerSettings['dateGrouping']}),[['day','Por dia'],['week','Por semana'],['month','Por mês']])}
    </div>
    {check('showOverdue','Exibir vencidos e datas passadas')}{check('hideEmptyDates','Ocultar datas sem documentos')}
    {check('showWeekends','Exibir fins de semana')}{check('showNoDeadline','Exibir coluna sem prazo')}{check('showBeforeAfter','Exibir colunas fora do período')}
    {check('pageTotals','Total desta página')}{check('queryTotals','Total geral da consulta')}
    <h3>Módulos analíticos</h3>
    <div className="tower-custom-list">{draft.modules.map(id=><div key={id} {...rowProps('modules',id)}>
     {checkbox(towerModuleNames[id],!draft.hiddenModules.includes(id),()=>patch({hiddenModules:toggle(draft.hiddenModules,id) as TowerModule[]}))}
     {controls('modules',id,towerModuleNames[id])}
    </div>)}</div>
   </>}
  </div>
  <footer className="tower-custom-footer">
   <Button variant="ghost" onClick={()=>setDraft(structuredClone(defaultTowerSettings))}>Restaurar padrão</Button>
   <Button variant="secondary" onClick={onClose}>Cancelar</Button>
   <Button variant="secondary" disabled={!refreshValid||busy} onClick={()=>onApply(draft,false)}>Aplicar alterações</Button>
   <Button busy={busy} disabled={!refreshValid} onClick={()=>onApply(draft,true)}>Salvar visualização</Button>
  </footer>
 </Modal></div>;
}
