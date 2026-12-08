import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import {ChevronLeft,ChevronRight} from 'lucide-react';
import { Link } from 'react-router-dom';
import {number} from '../api';
import {Button} from '../ui';
import {appointmentStatus} from './appointment-status';
import { stamp, dayLabel, display, Result, root, useRead, type Row } from './common';

export function documentType(type: string) {
  switch (type?.trim().toUpperCase()) {
    case 'CTE': case 'CT-E': return 'Conhecimento de Transporte Eletrônico';
    case 'RPS': return 'Recibo Provisório de Serviços';
    default: return type || 'Tipo não informado';
  }
}

export function hasDocumentValue(value: unknown) {
  if (typeof value !== 'string') return value != null;
  const text = value.trim();
  return text !== '' && text !== '—';
}

const groups = [
  ['Identificação', 'A B C D E F G H I J K L M N O P Q R S T U V BK BL BM'],
  ['Carga', 'AA AB AC AF AG AH AI AJ AK'],
  ['Prazos e situação', 'W X Y Z AD AE AR AS AT AU AV'],
  ['Viagem', 'AW AX AY AZ BA BB BC BD BE BF BG BH'],
  ['Ocorrências e observações', 'AL AM AN AO AP AQ BI BJ'],
] as const;

function DocumentDetails({doc}: {doc: Row}) {
  const query = useRead('documents/' + encodeURIComponent(doc.id));
  const destinationBranch = query.data?.fields?.find((field: Row) => field.column === 'U')?.value;
  return <section className="document-detail">
    <p className="document-type">{documentType(doc.type)}</p>
    <dl className="ops-document-fields document-summary">{Object.entries({
      Documento: doc.number, Situação: doc.status, Destino: doc.city || doc.destination || destinationBranch,
      Prazo: dayLabel(doc.due || doc.currentDue || doc.originalDue), Viagem: doc.trip,
    }).map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value || 'Não informado'}</dd></div>)}</dl>
    <Result q={query}>{data => <>{!!data.appointments?.length && <section><h3>Agendamentos do documento</h3><ul>{data.appointments.map((a:Row)=><li key={a.id}><strong>{appointmentStatus[a.status]||a.status}</strong>{a.windowStart && ' · '+stamp(a.windowStart)}{a.windowEnd && ' até '+stamp(a.windowEnd)}{a.protocol && ' · Protocolo '+a.protocol}</li>)}</ul></section>}{groups.map(([title, columns]) => {
      const fields = (data.fields || []).filter((field: Row) => columns.split(' ').includes(field.column) && field.value != null && field.value !== '');
      return fields.length ? <section key={title}><h3>{title}</h3><dl className="ops-document-fields">{fields.map((field: Row) =>
        <div key={field.column}><dt>{field.label}</dt><dd>{display(field.value)}</dd></div>)}</dl></section> : null;
    })}</>}</Result>
  </section>;
}

type DocumentPage = {items:Row[];total:number;pageSize:number};
type DocumentList = {
  page:number;
  data?:DocumentPage;
  readPage:(page:number,signal:AbortSignal)=>Promise<DocumentPage>;
};
type OpenDocument = {doc:Row;page:number;list?:DocumentPage;index:number};

export function useDocumentDetails(list?:DocumentList) {
  const [selected,select]=useState<OpenDocument|null>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState('');
  const request=useRef<AbortController|null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const listRegion = useRef<HTMLElement | null>(null);
  const documentId = useRef("");
  const back = useRef<HTMLButtonElement>(null);
  const positions = useRef<{element: HTMLElement; top: number; left: number}[]>([]);
  const active=Boolean(selected);
  const doc=selected?.doc;
  useEffect(()=>()=>request.current?.abort(),[]);
  function cancelMove(){
    request.current?.abort();
    request.current=null;
    setLoading(false);
    setError('');
  }
  function open(row: Row, trigger: HTMLElement) {
    cancelMove();
    opener.current = trigger;
    listRegion.current = trigger.closest('.op-table-scroll, .op-mobile-records, .modal-body');
    documentId.current = String(row.id);
    positions.current = [];
    for (let node: HTMLElement | null = trigger; node; node = node.parentElement) {
      if (node.scrollTop || node.scrollLeft) positions.current.push({element: node, top: node.scrollTop, left: node.scrollLeft});
    }
    const index=list?.data?.items.findIndex(item=>item.id===row.id)??-1;
    select({doc:row,page:list?.page??1,list:index>=0?list?.data:undefined,index});
  }
  const offset=selected?.list?(selected.page-1)*selected.list.pageSize+selected.index:0;
  async function move(direction:-1|1){
    if(!list||!selected?.list||request.current)return;
    const current=selected.list;
    const nextOffset=offset+direction;
    if(nextOffset<0||nextOffset>=current.total)return;
    const nextPage=Math.floor(nextOffset/current.pageSize)+1;
    const index=nextOffset%current.pageSize;
    setError('');
    if(nextPage===selected.page){
      const row=current.items[index];
      if(row)select({...selected,doc:row,index});
      return;
    }
    const controller=new AbortController();
    request.current=controller;
    setLoading(true);
    try{
      const next=await list.readPage(nextPage,controller.signal);
      if(controller.signal.aborted)return;
      const row=next.items[index];
      if(!row)throw new Error('A lista mudou. Volte à lista para atualizar a consulta.');
      select({doc:row,page:nextPage,list:next,index});
    }catch(cause){
      if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:'Não foi possível abrir o documento.');
    }finally{
      if(request.current===controller){request.current=null;setLoading(false);}
    }
  }
  useLayoutEffect(() => {
    if (active) back.current?.focus();
    else if (opener.current) {
      const trigger = opener.current.isConnected ? opener.current : listRegion.current?.querySelector<HTMLElement>(
        '[data-document-id="' + CSS.escape(documentId.current) + '"]'
      );
      trigger?.focus({preventScroll:true});
      positions.current.forEach(({element,top,left}) => { element.scrollTop = top; element.scrollLeft = left; });
    }
  }, [active]);
  useLayoutEffect(()=>{
    if(doc)back.current?.closest('.modal-body')?.scrollTo({top:0,behavior:'instant'});
  },[doc]);
  const link = (row: Row) => <Link data-document-id={row.id} to={root+'documentos/'+encodeURIComponent(row.id)} onClick={(event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    open(row,event.currentTarget);
  }}>{row.number}</Link>;
  const total=selected?.list?.total??0;
  const detail = doc && <>
    <div className="ops-document-toolbar">
      <button type="button" ref={back} className="ops-doc-back" onClick={()=>{cancelMove();select(null);}}>← Voltar à lista</button>
      {total>0&&<nav className="ops-document-navigation" aria-label="Navegação entre documentos" aria-busy={loading}>
        <Button type="button" variant="secondary" aria-label="Documento anterior" disabled={loading||offset===0} onClick={()=>void move(-1)}>
          <ChevronLeft size={15} aria-hidden="true"/>Anterior
        </Button>
        <span role="status">{loading?'Carregando documento…':`${number(offset+1)} de ${number(total)}`}</span>
        <Button type="button" variant="secondary" aria-label="Próximo documento" disabled={loading||offset+1>=total} onClick={()=>void move(1)}>
          Próximo<ChevronRight size={15} aria-hidden="true"/>
        </Button>
      </nav>}
      {error&&<p role="alert">{error}</p>}
    </div>
    <DocumentDetails doc={doc}/>
  </>;
  return {open, link, detail, active, title: doc && [doc.type,doc.number].filter(Boolean).join(' ')};
}
