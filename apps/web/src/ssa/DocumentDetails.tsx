import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import {appointmentStatus} from './appointment-status';
import { stamp, dayLabel, display, Result, root, useRead, type Row } from './common';

export function documentType(type: string) {
  switch (type?.trim().toUpperCase()) {
    case 'CTE': case 'CT-E': return 'Conhecimento de Transporte Eletrônico';
    case 'RPS': return 'Recibo Provisório de Serviços';
    default: return type || 'Tipo não informado';
  }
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

export function useDocumentDetails() {
  const [doc, select] = useState<Row | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const listRegion = useRef<HTMLElement | null>(null);
  const documentId = useRef("");
  const back = useRef<HTMLButtonElement>(null);
  const positions = useRef<{element: HTMLElement; top: number; left: number}[]>([]);
  function open(row: Row, trigger: HTMLElement) {
    opener.current = trigger;
    listRegion.current = trigger.closest('.op-table-scroll, .op-mobile-records, .modal-body');
    documentId.current = String(row.id);
    positions.current = [];
    for (let node: HTMLElement | null = trigger; node; node = node.parentElement) {
      if (node.scrollTop || node.scrollLeft) positions.current.push({element: node, top: node.scrollTop, left: node.scrollLeft});
    }
    select(row);
  }
  useLayoutEffect(() => {
    if (doc) back.current?.focus();
    else if (opener.current) {
      const trigger = opener.current.isConnected ? opener.current : listRegion.current?.querySelector<HTMLElement>(
        '[data-document-id="' + CSS.escape(documentId.current) + '"]'
      );
      trigger?.focus({preventScroll:true});
      positions.current.forEach(({element,top,left}) => { element.scrollTop = top; element.scrollLeft = left; });
    }
  }, [doc]);
  const link = (row: Row) => <Link data-document-id={row.id} to={root+'documentos/'+encodeURIComponent(row.id)} onClick={(event: MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    open(row,event.currentTarget);
  }}>{row.number}</Link>;
  const detail = doc && <><button type="button" ref={back} className="ops-doc-back" onClick={() => select(null)}>← Voltar à lista</button><DocumentDetails doc={doc}/></>;
  return {open, link, detail, active: !!doc, title: doc && [doc.type,doc.number].filter(Boolean).join(' ')};
}
