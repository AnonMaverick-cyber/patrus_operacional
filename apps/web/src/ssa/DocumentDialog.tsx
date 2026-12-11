import { ArrowRight, ArrowUpRight, CalendarDays, ChevronDown, FileText } from 'lucide-react';
import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { PrintDocuments } from './PrintDocuments';
import { number } from '../api';
import { Button, Modal } from '../ui';
import { Bucket, Pager, dayLabel, docLink, type Row } from './common';
import { DocumentNotice, documentNoticeKind } from './DocumentNotice';
import { treatmentLabels } from './TreatmentForm';
import './document-dialog.css';

export function CargoAppointment({note}:{note?:string|null}) {
  return note
    ? <span className="trip-appointment-note"><CalendarDays size={14} aria-hidden="true"/>Agendamento: sim · {note}</span>
    : <span className="appointment-absent">Sem indicação de agendamento</span>;
}

export function DocumentDialog({ title, subtitle, onClose, footer, children, className }: {
  title: string; subtitle?: string; onClose: () => void; footer?: ReactNode; children: ReactNode; className?: string;
}) {
  return <div className={['document-dialog-shell', className].filter(Boolean).join(' ')}><Modal wide title={title} subtitle={subtitle} onClose={onClose} footer={footer}>{children}</Modal></div>;
}

export function DocumentDialogFooter({ query, total, page, pageSize, setPage, action }: {
  query: URLSearchParams; total?: number; page: number; pageSize: number; setPage: (page: number) => void; action?: ReactNode;
}) {
  return <div className="document-dialog-footer">
    {total != null && total > pageSize && <Pager total={total} page={page} size={pageSize} set={setPage}/>}
    <PrintDocuments query={query} title={query.get('trip')?'Documentos da viagem '+query.get('trip'):'Documentos da consulta'} disabled={!total}/>
    <Link to={docLink(Object.fromEntries(query))}>Abrir consulta completa<ArrowUpRight size={16} aria-hidden="true"/></Link>
    {action}
  </div>;
}

export function DocumentSearch({onSearch}:{onSearch:(term:string)=>void}){
  return <form className="ssa-toolbar" onSubmit={event=>{
    event.preventDefault();
    onSearch(String(new FormData(event.currentTarget).get('document')||'').trim());
  }}>
    <label>Buscar nesta lista <input name="document" type="search" placeholder="Número do CT-e, RPS ou NF" maxLength={150}/></label>
    <Button type="submit">Buscar</Button>
    <Button type="reset" variant="ghost" onClick={()=>onSearch('')}>Limpar busca</Button>
  </form>;
}

export function DocumentCounts({ total, summary }: { total: number; summary?: { p0: number; p1: number; untreated: number } }) {
  if (!summary) return <p className="document-dialog-count"><strong>{number(total)}</strong> {total===1?'documento':'documentos'}</p>;
  return <dl className="document-dialog-counts" aria-label="Resumo da consulta">
    <div><dt>Documentos</dt><dd>{number(total)}</dd></div>
    <div data-priority="P0"><dt>P0 · Crítica</dt><dd>{number(summary.p0)}</dd></div>
    <div data-priority="P1"><dt>P1 · Alta</dt><dd>{number(summary.p1)}</dd></div>
    <div><dt>Sem tratativa</dt><dd>{number(summary.untreated)}</dd></div>
  </dl>;
}

export function documentDeadline(doc: Row) {
  const due = doc.due || doc.currentDue || doc.originalDue;
  return due ? [dayLabel(due), String(due).match(/[T ](\d{2}:\d{2})/)?.[1]].filter(Boolean).join(' às ') : 'Sem prazo informado';
}

export function DocumentCards({ rows, notice, priority, renderNumber, onOpen, selection, onSelect, onTreat }: {
  rows: Row[];
  notice?: ReturnType<typeof documentNoticeKind>;
  priority?: boolean;
  renderNumber?: (doc: Row) => ReactNode;
  onOpen?: (doc: Row, trigger: HTMLElement) => void;
  selection?: Record<string, boolean>;
  onSelect?: (id: string, checked: boolean) => void;
  onTreat?: (doc: Row, trigger: HTMLElement) => void;
}) {
  if (!rows.length) return <div className="document-dialog-empty"><FileText size={26} aria-hidden="true"/>
    <p>{notice === 'occurrence' ? 'Nenhum documento em aberto com ocorrência nesta consulta.'
      : 'Nenhum documento em aberto para esta seleção.'}</p>
  </div>;

  return <ul className="document-dialog-cards" aria-label="Documentos da consulta">{rows.map(doc => {
    const due = doc.due || doc.currentDue || doc.originalDue;
    const urgency = doc.priority === 'P0' || doc.priority === 'P1' ? doc.priority : undefined;
    const treatment = treatmentLabels[doc.treatment];
    const facts = [
      ['Viagem', doc.trip], ['Situação', doc.status], ['Bairro', doc.neighborhood],
      ['Prazo original', doc.originalDue && dayLabel(doc.originalDue)],
      ['Prazo atualizado', doc.currentDue && dayLabel(doc.currentDue)],
      ['Última ocorrência informada', notice !== 'occurrence' && doc.occurrence],
      ['Responsável', doc.latestTreatment?.assignee], ['Próxima ação', doc.latestTreatment?.nextAction],
    ].filter(([, value]) => value != null && value !== '' && value !== false);
    const identity = [doc.type, doc.number].filter(Boolean).join(' ');
    return <li className="document-dialog-card" key={doc.id} data-priority={urgency}>
      <header className="document-dialog-card-head">
        <div className="document-dialog-id">
          {onSelect && <label className="document-dialog-select"><input type="checkbox" aria-label={'Selecionar '+doc.number} checked={!!selection?.[doc.id]} onChange={event=>onSelect(doc.id,event.target.checked)}/></label>}
          <div><span className="document-dialog-type"><FileText size={14} aria-hidden="true"/>{doc.type || 'Documento'}</span>
            <strong>{renderNumber ? renderNumber(doc) : doc.number}</strong></div>
        </div>
        <div className="document-dialog-badges">
          {doc.priority && <span className={'priority-document-badge '+doc.priority}>{doc.priority}</span>}
          {doc.bucket && <Bucket v={doc.bucket}/>}
        </div>
      </header>
      <div><strong>NF</strong> {doc.invoice || 'Não informada'}</div>
      <div className="document-dialog-deadline">
        <CalendarDays size={18} aria-hidden="true"/>
        <div><span>{due ? 'Prazo de entrega' : 'Prazo'}</span><strong>{documentDeadline(doc)}</strong>
          {doc.priorityExplanation && <small>{doc.priorityExplanation}</small>}</div>
      </div>
      {notice && <DocumentNotice kind={notice} row={doc}/>}
      <dl className="document-dialog-parties">
        <div><dt>Remetente</dt><dd>{doc.sender || 'Não informado'}</dd></div>
        <div><dt>Destinatário</dt><dd>{doc.customer || doc.recipient || 'Não informado'}</dd>{doc.city && <dd className="document-dialog-secondary">{doc.city}</dd>}</div>
        <div className="document-dialog-cargo"><dt>Carga</dt><dd>{[
          doc.cargo || 'Tipo não informado',
          doc.volumes != null && `${number(doc.volumes)} ${Number(doc.volumes)===1 ? 'volume' : 'volumes'}`,
          doc.weight != null && `${number(doc.weight)} kg`,
        ].filter(Boolean).join(' · ')}</dd><dd><CargoAppointment note={doc.appointmentNote}/></dd></div>
      </dl>
      {facts.length > 0 && <details className="document-dialog-extra">
        <summary>Mais informações<ChevronDown size={16} aria-hidden="true"/></summary>
        <dl className="document-dialog-parties">{facts.map(([label, value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      </details>}
      {(priority || treatment || onOpen) && <div className="document-dialog-card-actions">
        {(priority || treatment) && <span>{treatment || 'Sem tratativa'}</span>}
        {onTreat && <Button variant="secondary" type="button" onClick={event=>onTreat(doc,event.currentTarget)}>{doc.treatment?'Continuar tratativa':'Abrir tratativa'}</Button>}
        <PrintDocuments documentRow={doc} title={identity}/>
        {onOpen && <Button type="button" aria-label={'Ver detalhes de '+identity} onClick={event=>onOpen(doc,event.currentTarget)}>Ver detalhes <ArrowRight size={15} aria-hidden="true"/></Button>}
      </div>}
    </li>;
  })}</ul>;
}
