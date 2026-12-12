import {DocumentNotice, documentNoticeKind} from './DocumentNotice';
import {CargoAppointment, DocumentSearch, DocumentCards, DocumentCounts, DocumentDialog, DocumentDialogFooter, documentDeadline} from './DocumentDialog';
import {TreatmentForm,treatmentLabels} from './TreatmentForm';
import {hasDocumentValue,useDocumentDetails} from './DocumentDetails';
import {useEffect,useMemo,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {flexRender,getCoreRowModel,useReactTable,type ColumnDef,type ColumnSizingState,type RowSelectionState,type Row as TableRow} from '@tanstack/react-table';
import {useQueryClient} from '@tanstack/react-query';
import {ArrowDown,ArrowUp,LayoutGrid,Pin,Settings2,Table2} from 'lucide-react';
import {usePortal} from '../App';
import {api,can,number,save} from '../api';
import {Button,Field,Modal} from '../ui';
import {stamp,display,Result,useRead,useWrite,type Row} from './common';
import './operational-table.css';
import {useMediaQuery} from '../layout/useMediaQuery';

export type OperationalColumn={id:string;label:string;value?:(row:Row)=>unknown;cell?:(row:Row)=>ReactNode;numeric?:boolean;total?:boolean;className?:string;sort?:string;group?:string;width?:number};
export type TableConfiguration={hidden:string[];order:string[];pinned:string[];rightPinned:string[];widths:ColumnSizingState;density?:string;stickyFooter?:boolean};
export type OperationalGroup={id:string;tone?:string;label:string;rows:Row[];count:number;docs:number;volumes:number;totalGeneral?:number;cte?:number;rps?:number;tractor?:number;trailer1?:number;trailer2?:number;totals?:Row};
type Grouping={groups:OperationalGroup[];collapsed:string[];onToggle:(id:string)=>void};
export function OperationalTable({rows,columns,sort,onSort,selection,onSelection,totals,pageTotals,persistSettings=true,configuration,onConfiguration,showPageTotals=true,showQueryTotals=true,grouping,mobilePrimaryCell,mobileHighlights:highlightIds,mobileTotals,rowTone}:{rows:Row[];columns:OperationalColumn[];sort?:string;onSort?:(key:string)=>void;selection?:RowSelectionState;onSelection?:(next:RowSelectionState)=>void;totals?:Row;pageTotals?:Row;persistSettings?:boolean;configuration?:TableConfiguration;onConfiguration?:(next:TableConfiguration)=>void;showPageTotals?:boolean;showQueryTotals?:boolean;grouping?:Grouping;mobilePrimaryCell?:(row:Row)=>ReactNode;mobileHighlights?:string[];mobileTotals?:ReactNode;rowTone?:(row:Row)=>string}){
 const {user}=usePortal(),client=useQueryClient(),{run,busy}=useWrite();
 const mobile=useMediaQuery('(max-width: 720px)');
 const pref=(persistSettings?user.preferences?.tower:null)||{},[configure,setConfigure]=useState(false),[localHidden,setHidden]=useState<string[]>(pref.hidden||[]),[localOrder,setOrder]=useState<string[]>(pref.order||[]),[localPinned,setPinned]=useState<string[]>(pref.pinned||['trip']),[localWidths,setWidths]=useState<ColumnSizingState>(pref.widths||{});
 const hidden=configuration?.hidden||localHidden,order=configuration?.order||localOrder,pinned=configuration?.pinned||localPinned,widths=configuration?.widths||localWidths;
 const resize=(next:ColumnSizingState|((old:ColumnSizingState)=>ColumnSizingState))=>{const result=typeof next==='function'?next(widths):next;if(configuration&&onConfiguration)onConfiguration({...configuration,widths:result});else setWidths(result);};
 const definitions=useMemo<ColumnDef<Row>[]>(()=>[
  ...(onSelection?[{id:'select',header:()=> <input aria-label="Selecionar esta página" type="checkbox" checked={rows.length>0&&rows.every(r=>selection?.[r.id||r.trip])} onChange={e=>onSelection(e.target.checked?Object.fromEntries(rows.map(r=>[r.id||r.trip,true])):{})}/>,cell:({row}:any)=><input aria-label={'Selecionar '+(row.original.number||row.original.trip)} type="checkbox" checked={!!selection?.[row.original.id||row.original.trip]} onChange={e=>onSelection({...selection,[row.original.id||row.original.trip]:e.target.checked})}/>,size:44,enableResizing:false} as ColumnDef<Row>]:[]),
  ...columns.map(c=>({id:c.id,accessorFn:(r:Row)=>c.value?c.value(r):r[c.id],header:c.label,cell:({row}:any)=>c.cell?c.cell(row.original):display(c.value?c.value(row.original):row.original[c.id]),size:widths[c.id]||c.width||140,minSize:70,maxSize:600}))
 ],[rows,columns,selection,onSelection,widths]);
 const table=useReactTable({data:rows,columns:definitions,getCoreRowModel:getCoreRowModel(),getRowId:r=>r.id||r.trip,columnResizeMode:'onChange',onColumnSizingChange:resize,state:{columnSizing:widths,columnVisibility:Object.fromEntries(hidden.map(k=>[k,false])),columnOrder:['select',...order,...columns.map(c=>c.id).filter(id=>!order.includes(id))],columnPinning:{left:['select',...pinned].filter(id=>definitions.some(c=>c.id===id)),right:configuration?.rightPinned||[]}}});
 const sticky=(column:any):CSSProperties=>column.getIsPinned()?{position:'sticky',...(column.getIsPinned()==='right'?{right:column.getAfter('right')}:{left:column.getStart('left')}),zIndex:2,background:'var(--surface)'}:{};
 const move=(id:string,delta:number)=>{const next=[...new Set([...order,...columns.map(c=>c.id)])],i=next.indexOf(id),j=Math.min(next.length-1,Math.max(0,i+delta));[next[i],next[j]]=[next[j],next[i]];setOrder(next);};
 const persist=()=>run(async()=>{if(persistSettings){const current=client.getQueryData<Row>(['account'])?.user.preferences?.tower||pref;const tower={...current,hidden,order,widths,pinned};const saved=await save('/account/preferences',{tower});client.setQueryData(['account'],(old:Row)=>old?{...old,user:{...old.user,preferences:saved}}:old);}setConfigure(false);},persistSettings?'Configuração da tabela salva.':'Configuração aplicada nesta consulta.');
 const leaf=[...table.getLeftVisibleLeafColumns(),...table.getCenterVisibleLeafColumns(),...table.getRightVisibleLeafColumns()],groups:{name:string;count:number}[]=[];
 for(const c of leaf){const name=columns.find(x=>x.id===c.id)?.group||'';if(groups.at(-1)?.name===name)groups.at(-1)!.count++;else groups.push({name,count:1});}
 const [dragColumn,setDragColumn]=useState('');
 const dropColumn=(target:string)=>{
  if(!configuration||!onConfiguration||!dragColumn||target===dragColumn)return;
  const from=table.getColumn(dragColumn)?.getIsPinned(),to=table.getColumn(target)?.getIsPinned();
  if(from!==to)return;
  const ids=from==='left'?configuration.pinned:from==='right'?configuration.rightPinned:order;
  const next=ids.filter(id=>id!==dragColumn);
  next.splice(next.indexOf(target),0,dragColumn);
  onConfiguration({...configuration,[from==='left'?'pinned':from==='right'?'rightPinned':'order']:next});
 };
 const labelColumn=leaf.find(column=>column.id!=='select')?.id;
 const grouped=groups.some(g=>g.name),footers=[...(pageTotals&&showPageTotals?[{label:'Total desta página',values:pageTotals}]:[]),...(totals&&showQueryTotals?[{label:'Total geral da consulta',values:totals}]:[]),...(!pageTotals&&!totals&&showPageTotals?[{label:'Total desta página',values:null}]:[])];
 const mobileColumns=leaf.map(c=>columns.find(x=>x.id===c.id)).filter((c):c is OperationalColumn=>!!c),mobilePrimary=mobileColumns.find(c=>['trip','number'].includes(c.id))||mobileColumns[0],mobileStatus=mobileColumns.find(c=>['status','priority'].includes(c.id)&&c.id!==mobilePrimary?.id),mobileHighlights=mobileColumns.filter(c=>![mobilePrimary?.id,mobileStatus?.id,'actions'].includes(c.id)).filter(c=>!highlightIds||highlightIds.includes(c.id)).slice(0,4),mobileMore=mobileColumns.filter(c=>![mobilePrimary?.id,mobileStatus?.id,'actions',...mobileHighlights.map(x=>x.id)].includes(c.id));
 const groupToggle=(group:OperationalGroup)=><button type="button" className="tower-group-toggle" style={{'--group-tone':group.tone} as CSSProperties} aria-expanded={!grouping?.collapsed.includes(group.id)} onClick={()=>grouping?.onToggle(group.id)}><span aria-hidden="true">{grouping?.collapsed.includes(group.id)?"▸":"▾"}</span><strong>{group.label}</strong><small>{number(group.count)} viagens · {number(group.docs)} documentos · {number(group.volumes)} volumes</small></button>;
 const statusStyle=(row:Row)=>rowTone?{'--op-row-tone':rowTone(row)} as CSSProperties:undefined;
 const renderRow=(row:TableRow<Row>)=><tr key={row.id} style={statusStyle(row.original)} className={rowTone?'op-tinted-row':undefined}>{row.getVisibleCells().map(cell=>{const c=columns.find(c=>c.id===cell.column.id);return <td className={[c?.className,c?.numeric?'numeric':'',cell.column.getIsPinned()?'op-pinned':''].filter(Boolean).join(' ')} style={{width:cell.column.getSize(),...sticky(cell.column)}} key={cell.id}>{flexRender(cell.column.columnDef.cell,cell.getContext())}</td>})}</tr>;
 const mobileValue = (column:OperationalColumn,row:Row) => column.cell ? column.cell(row) : display(column.value ? column.value(row) : row[column.id]);
 const mobileFacts = (list:OperationalColumn[],row:Row) => <dl>{list.map(column=>
  <div key={column.id}><dt>{column.label}</dt><dd>{mobileValue(column,row)}</dd></div>)}</dl>;
 const renderCard = (row:Row) => {
  const id=row.id||row.trip;
  const details=<>{mobileHighlights.length>0&&mobileFacts(mobileHighlights,row)}
   {mobileMore.length>0&&<details className="op-mobile-more"><summary>Mais informações ({mobileMore.length})</summary>{mobileFacts(mobileMore,row)}</details>}
   {columns.find(column=>column.id==='actions')?.cell?.(row)}</>;
  return <article className={'panel op-mobile-record'+(rowTone?' op-tinted-row':'')} style={statusStyle(row)} key={id}>
   <header className="op-mobile-title">
    {onSelection&&<input type="checkbox" aria-label={'Selecionar '+(row.number||row.trip)} checked={!!selection?.[id]}
     onChange={event=>onSelection({...selection,[id]:event.target.checked})}/>}
    <strong>{mobilePrimaryCell?mobilePrimaryCell(row):mobilePrimary&&mobileValue(mobilePrimary,row)}</strong>
    {mobileStatus&&<span>{mobileValue(mobileStatus,row)}</span>}
    {row.priority&&!mobileStatus&&<span className={'ct-priority '+row.priority}>{row.priority}</span>}
   </header>
   {mobilePrimaryCell?<details className="op-mobile-more"><summary>Detalhes da viagem</summary>{details}</details>:details}
  </article>;
 };
 return <>{!configuration&&<div className="op-table-tools"><span>{rows.length} registros nesta página · ordenação aplicada à consulta</span><Button variant="ghost" onClick={()=>setConfigure(true)}><Settings2 size={16}/>Configurar colunas</Button></div>}
  {!mobile&&<div className={'op-table-scroll density-'+(configuration?.density||'normal')+(grouped?' grouped':'')+(configuration?.stickyFooter===false?' unpinned-footer':'')}
  tabIndex={0} role="region" aria-label="Tabela operacional">
  <table style={{width:table.getTotalSize()}}>
   <colgroup>{leaf.map(c=><col key={c.id} style={{width:c.getSize()}}/>)}</colgroup>
   <thead>
    {grouped&&<tr className="op-group-head">{groups.map((g,i)=><th key={i} colSpan={g.count} scope="colgroup">{g.name}</th>)}</tr>}
    {table.getHeaderGroups().map(group=><tr key={group.id}>{group.headers.map(h=>{
     const c=columns.find(c=>c.id===h.id),key=c?.sort,pin=h.column.getIsPinned();
     return <th key={h.id} scope="col" className={[c?.className,c?.numeric?'numeric':'',pin?'op-pinned':''].filter(Boolean).join(' ')}
      style={{width:h.getSize(),...sticky(h.column)}}
      onDragOver={e=>{if(dragColumn)e.preventDefault();}} onDrop={e=>{e.preventDefault();dropColumn(h.id);setDragColumn('');}}
      aria-sort={!key?undefined:sort===key?'ascending':sort==='-'+key?'descending':undefined}>
      {onSort&&key?<button type="button" className="op-sort" onClick={()=>onSort(sort===key?'-'+key:key)}>
       {flexRender(h.column.columnDef.header,h.getContext())}{sort===key?' ↑':sort==='-'+key?' ↓':''}
      </button>:flexRender(h.column.columnDef.header,h.getContext())}
      {onConfiguration&&h.id!=='totalGeneral'&&<span className="op-column-grip" draggable title="Arrastar coluna" aria-hidden="true"
       onDragStart={e=>{e.dataTransfer.setData('text/plain',h.id);setDragColumn(h.id);}} onDragEnd={()=>setDragColumn('')}>⋮</span>}
       {h.column.getCanResize()&&<span role="separator" tabIndex={0} aria-orientation="vertical" aria-label={'Redimensionar '+c?.label} aria-valuemin={70} aria-valuemax={600} aria-valuenow={h.getSize()} className="op-resize"
        onKeyDown={e=>{
         if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
         e.preventDefault();
         const size=e.key==='Home'?70:e.key==='End'?600:Math.max(70,Math.min(600,h.getSize()+(e.key==='ArrowRight'?10:-10)));
         resize(old=>({...old,[h.id]:size}));
        }}
       onMouseDown={h.getResizeHandler()} onTouchStart={h.getResizeHandler()}/>}
     </th>;
    })}</tr>)}
   </thead>
   {grouping?grouping.groups.map(group=><tbody key={group.id}>
    <tr className="tower-group-row"><th colSpan={leaf.length} scope="rowgroup">{groupToggle(group)}</th></tr>
    {group.totals&&<tr className="tower-group-subtotal" aria-label={'Subtotal de '+group.label}>
     {leaf.map(column=>{
      const config=columns.find(c=>c.id===column.id);
      const value=(config?.numeric||config?.total)?number(group.totals?.[column.id]??0):'';
      return <td key={column.id} style={sticky(column)} className={[config?.className,config?.numeric?'numeric':''].filter(Boolean).join(' ')}>
       {column.id===labelColumn&&value===''?'Subtotal do grupo':value}
      </td>;
     })}
    </tr>}
    {!grouping.collapsed.includes(group.id)&&group.rows.map(row=>renderRow(table.getRow(row.id||row.trip)))}
   </tbody>):<tbody>{table.getRowModel().rows.map(renderRow)}</tbody>}
   <tfoot>{footers.map((footer,index)=><tr className={footer.values===totals&&totals?'op-query-footer':''} key={footer.label} aria-label={footer.label}>
    {leaf.map(column=>{
     const config=columns.find(x=>x.id===column.id);
     const value=(config?.numeric||config?.total)?number(footer.values?.[column.id]??rows.reduce((n,r)=>n+Number(config.value?config.value(r):r[column.id]||0),0)):'';
     const style={...sticky(column),bottom:configuration?.stickyFooter===false?undefined:(footers.length-index-1)*38,zIndex:column.getIsPinned()?6:3};
     return <td style={style} className={[config?.className,config?.numeric?'numeric':''].filter(Boolean).join(' ')} key={column.id}>
      {column.id===labelColumn?<><span title={footer.label}>{footer.label}</span>{footer.values?.trips!==undefined&&<small>{number(footer.values.trips)} viagens</small>}{value!==''&&<strong>{value}</strong>}</>:value}
     </td>;
    })}
   </tr>)}</tfoot>
  </table>
  {!rows.length&&<p className="op-empty">Nenhum registro atende aos filtros.</p>}
  </div>}
  {mobile&&<div className="op-mobile-records">{onSelection&&rows.length>0&&<label className="op-select-page"><input type="checkbox" checked={rows.every(row=>selection?.[row.id||row.trip])} onChange={event=>onSelection(event.target.checked?Object.fromEntries(rows.map(row=>[row.id||row.trip,true])):{})}/>Selecionar esta página</label>}{grouping?grouping.groups.map(group=><section key={group.id} className="tower-mobile-group">{groupToggle(group)}{!grouping.collapsed.includes(group.id)&&group.rows.map(renderCard)}</section>):rows.map(renderCard)}{mobileTotals}{!rows.length&&<p className="op-empty">Nenhum registro atende aos filtros.</p>}</div>}
  {configure&&<Modal title="Configurar colunas" onClose={()=>setConfigure(false)} wide><p>Arraste a borda do cabeçalho ou use as setas do teclado para ajustar a largura. {persistSettings?'As opções abaixo são salvas na sua conta.':'As opções abaixo valem somente enquanto esta consulta estiver aberta.'}</p><div className="op-column-settings">{[...new Set([...order,...columns.map(c=>c.id)])].filter(id=>columns.some(c=>c.id===id)).map(id=><div key={id}><label><input type="checkbox" checked={!hidden.includes(id)} onChange={()=>setHidden(hidden.includes(id)?hidden.filter(k=>k!==id):[...hidden,id])}/>{columns.find(c=>c.id===id)?.label}</label><button type="button" title="Mover antes" aria-label={'Mover antes '+id} onClick={()=>move(id,-1)}><ArrowUp size={15}/></button><button type="button" title="Mover depois" aria-label={'Mover depois '+id} onClick={()=>move(id,1)}><ArrowDown size={15}/></button><button type="button" aria-pressed={pinned.includes(id)} title="Fixar coluna" aria-label={'Fixar '+id} onClick={()=>setPinned(pinned.includes(id)?pinned.filter(k=>k!==id):[...pinned.slice(-3),id])}><Pin size={15}/></button></div>)}</div><Button busy={busy} onClick={persist}>{persistSettings?'Salvar configuração':'Aplicar configuração'}</Button></Modal>}</>;
}

export function DocumentDrawer({query:initialQuery,title,close}:{query:URLSearchParams;title:string;close:()=>void}){
 const [page,setPage]=useState(1),[selected,setSelected]=useState<RowSelectionState>({}),{user}=usePortal(),{run,busy}=useWrite();
 const [documentNumber,setDocumentNumber]=useState('');
 const query=new URLSearchParams(initialQuery);
 if(documentNumber)query.set('documentLookup',documentNumber);
 const [preferTable,setPreferTable]=useState(false);
 const mobile=useMediaQuery('(max-width: 720px)');
 const showTable=preferTable&&!mobile;
 const canTreat=can(user,'operational','treat');
 const path=(pageNumber:number)=>{
  const params=new URLSearchParams(query);
  params.set('page',String(pageNumber));
  return 'documents?'+params;
 };
 const q=useRead(path(page));
 const details=useDocumentDetails({page,data:q.data,readPage:(number,signal)=>api('/ssa/'+path(number),{signal})});
 const priorityList=query.get('measureFilter')==='critical'||query.get('treatmentContext')==='true';
 const [editing,setEditing]=useState<Row|null>(null);
 const trigger=useRef<HTMLElement|null>(null);
 const back=useRef<HTMLButtonElement|null>(null);
 const bulkForm=useRef<HTMLFormElement>(null);
 useEffect(()=>{if(editing)back.current?.focus();},[editing]);
 const returnToList=()=>{setEditing(null);requestAnimationFrame(()=>trigger.current?.focus());};
 const openTreatment=(row:Row,element:HTMLElement)=>{trigger.current=element;setEditing(row);};
 useEffect(()=>setSelected({}),[page]);
 const treatmentColumn:OperationalColumn={id:'treatment',label:'Tratativa',cell:r=>treatmentLabels[r.treatment]||'Sem tratativa'};
 const cols:OperationalColumn[]=[{id:'number',label:'Documento',cell:details.link},{id:'type',label:'Tipo'},{id:'invoice',label:'Nota fiscal'},{id:'customer',label:'Destinatário'},{id:'sender',label:'Remetente'},{id:'city',label:'Cidade'},{id:'neighborhood',label:'Bairro'},{id:'cargo',label:'Tipo de carga'},{id:'volumes',label:'Volumes',numeric:true},{id:'originalDue',label:'Prazo original'},{id:'currentDue',label:'Prazo atualizado'},{id:'occurrence',label:'Ocorrência'},{id:'priority',label:'Prioridade'},treatmentColumn];
 const notice = documentNoticeKind(query);
 const noticeColumns:OperationalColumn[] = notice ? [
   cols[0], {id:notice,label:'Ocorrência',width:240,cell:r=><DocumentNotice kind={notice} row={r}/>},
   ...cols.filter(c=>c.id!=='number'&&c.id!==notice),
 ] : cols;
 const priorityColumns:OperationalColumn[]=[
   {...cols[0],width:108,cell:r=><span className="priority-document-field">{details.link(r)}{r.type&&<small>{r.type}</small>}</span>},
   {id:'invoice',label:'NF',width:120},
   {id:'priority',label:'Prioridade',width:86,cell:r=><span className={'priority-document-badge '+r.priority}>{display(r.priority)}</span>},
   {id:'due',label:'Prazo e motivo',width:178,cell:r=><span className="priority-document-field">
    <strong>{documentDeadline(r)}</strong>{r.priorityExplanation&&<small>{r.priorityExplanation}</small>}
    {r.due&&r.deadlineSource&&<small>Prazo {r.deadlineSource.toLocaleLowerCase('pt-BR')}</small>}
   </span>},
   {id:'sender',label:'Remetente',width:160},
   {id:'customer',label:'Destinatário',width:178,cell:r=><span className="priority-document-field">
    {r.customer||'Não informado'}{r.city&&<small>{r.city}</small>}
   </span>},
   {id:'cargo',label:'Carga',width:135,cell:r=><span className="priority-document-field">
    {r.cargo||'Tipo não informado'}{r.volumes!=null&&<small>{number(r.volumes)} {Number(r.volumes)===1?'volume':'volumes'}</small>}
    {r.weight!=null&&<small>{number(r.weight)} kg</small>}
    <CargoAppointment note={r.appointmentNote}/>
   </span>},
   treatmentColumn,
   {id:'assignee',label:'Responsável',value:r=>r.latestTreatment?.assignee},
   {id:'nextAction',label:'Próxima ação',width:230,value:r=>r.latestTreatment?.nextAction},
   ...(canTreat?[{id:'actions',label:'Ação',cell:(r:Row)=><button type="button" className="text-button" onClick={event=>openTreatment(r,event.currentTarget)}>{r.treatment?'Continuar tratativa':'Abrir tratativa'}</button>}]:[]),
 ];
 const items:Row[]=q.data?.items??[];
 const visibleColumns=(priorityList?priorityColumns:noticeColumns).filter(column=>{
  if(['number','priority','due','treatment','actions'].includes(column.id))return true;
  return items.some(row=>{
   if(priorityList&&column.id==='customer')return [row.customer,row.city].some(hasDocumentValue);
   if(priorityList&&column.id==='cargo')return true;
   return hasDocumentValue(column.value?column.value(row):row[column.id]);
  });
 });
 const ids=Object.entries(selected).filter(([,checked])=>checked).map(([id])=>id);
 const showingList=!details.active&&!editing;
 return <DocumentDialog className="document-dialog-format-switch" title={editing?'Tratativa · '+editing.type+' '+editing.number:details.title || title} onClose={close}
  footer={showingList&&<DocumentDialogFooter query={query} total={q.data?.total} page={page} pageSize={q.data?.pageSize || 12} setPage={setPage}
   action={canTreat&&ids.length>0&&<Button type="button" onClick={()=>{
    bulkForm.current?.scrollIntoView({block:'start'});
    bulkForm.current?.querySelector('select')?.focus({preventScroll:true});
   }}>Tratar seleção ({number(ids.length)})</Button>}/> }>
  {editing&&<section className="document-dialog-treatment">
   <button ref={back} className="button secondary" type="button" onClick={returnToList}>Voltar à lista</button>
   <p><strong>{editing.priority}</strong>{editing.priorityExplanation && ' · '+editing.priorityExplanation}</p>
   <p>Prazo de entrega · {documentDeadline(editing)}</p><TreatmentForm editing={[editing]} onSaved={returnToList}/>
  </section>}
  {details.detail}
  <div hidden={!showingList}><DocumentSearch onSearch={term=>{setPage(1);setSelected({});setDocumentNumber(term);}}/><Result q={q}>{d=><>
   <DocumentCounts total={d.total} summary={priorityList ? d.totals?.prioritySummary : undefined}/>
   {items.length>0&&(!mobile||canTreat)&&<div className="document-dialog-tools">
    {!mobile&&<Button className="document-dialog-format-button" variant="secondary" type="button" onClick={()=>setPreferTable(!showTable)}>
     {showTable?<LayoutGrid size={16} aria-hidden="true"/>:<Table2 size={16} aria-hidden="true"/>}{showTable?'Ver em cartões':'Ver em tabela'}
    </Button>}
    {canTreat&&!showTable&&<label><input type="checkbox" checked={items.every(row=>selected[row.id])}
     onChange={event=>setSelected(event.target.checked?Object.fromEntries(items.map(row=>[row.id,true])):{})}/>Selecionar esta página</label>}
    {ids.length>0&&<span role="status">{number(ids.length)} {ids.length===1?'selecionado':'selecionados'}</span>}
   </div>}
   {showTable ? <div className={'document-dialog-table'+(priorityList?' priority-documents':notice?' notice-document-list':'')}>
    <OperationalTable persistSettings={false} showPageTotals={!priorityList&&!notice} rows={items} columns={visibleColumns}
     selection={selected} onSelection={canTreat?setSelected:undefined}/>
   </div> : <DocumentCards rows={items} notice={notice} priority={priorityList} renderNumber={details.link}
    selection={selected} onSelect={canTreat?(id,checked)=>setSelected(current=>({...current,[id]:checked})):undefined} onTreat={canTreat&&priorityList?openTreatment:undefined}/>}
  </>}</Result>
  {canTreat&&ids.length>0&&<form ref={bulkForm} className="op-bulk" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void run(async()=>{await save('/ssa/treatments',{documents:ids,status:f.get('status'),note:f.get('note'),nextAction:f.get('nextAction')});setSelected({});},'Tratamento coletivo registrado.');}}><h3>Tratar {ids.length} {ids.length===1?'documento selecionado':'documentos selecionados'}</h3><Field label="Situação do tratamento"><select name="status"><option value="analysis">Em análise</option><option value="awaiting_unloading">Aguardando descarga</option><option value="awaiting_branch">Aguardando outra filial</option><option value="action_taken">Em tratamento</option><option value="resolved">Resolvido</option></select></Field><Field label="Justificativa"><textarea name="note" required minLength={3} maxLength={1000}/></Field><Field label="Próxima ação"><input name="nextAction" maxLength={1000}/></Field><Button busy={busy}>Registrar tratamento em meu nome</Button></form>}
  </div>
 </DocumentDialog>;
}
