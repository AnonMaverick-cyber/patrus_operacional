import { useState } from 'react';
import { save, can } from '../api';
import { usePortal } from '../App';
import { Button, Field, Modal } from '../ui';
import { Grid, Head, Pager, Result, stamp, useFilters, useRead, useWrite, type Row, type Col } from './common';

const labels:Record<string,string>={
  CLIENT_CONFLICT:'CNPJ divergente do vínculo',MISSING_TAX:'CNPJ ausente',INVALID_TAX:'CNPJ inválido',
  UNREGISTERED:'Cliente não cadastrado',MISSING_NAME:'Razão social ausente',INVALID_KEY:'Chave CT-e inválida',
  UNKNOWN_TYPE:'Tipo documental desconhecido',SOURCE_USER:'Usuário da origem não classificado',
  REFERENCE:'Referência insuficiente',DATE:'Data inconsistente',DUPLICATE_DOCUMENT:'Documento duplicado',
  SOURCE_CONFLICT:'Conflito entre fontes',DUPLICATE_CLIENT:'Cliente duplicado no lote',
  AMBIGUOUS_CLIENT:'Razão divergente no lote',INVALID_CLIENT:'Cadastro inválido no lote',
};

function Review({issue,close}:{issue:Row;close:()=>void}) {
  const [search,setSearch]=useState(''),[client,setClient]=useState<Row|null>(null),[reason,setReason]=useState('');
  const identity=['CLIENT_CONFLICT','MISSING_TAX','INVALID_TAX','UNREGISTERED'].includes(issue.kind);
  const clients=useRead('scheduling-clients?pageSize=20&q='+encodeURIComponent(search),identity && !!search.trim());
  const {run,busy}=useWrite();
  return <Modal title="Revisar divergência" onClose={close}><form className="ssa-form" onSubmit={e=>{
    e.preventDefault();
    void run(async()=>{await save('/ssa/scheduling-quality/'+issue.id+'/review',{reason,clientId:client?.id});close();},'Revisão registrada.');
  }}>
    <strong>{issue.reference} · {labels[issue.kind]}</strong><p>{issue.evidence}</p>
    {identity&&<><p>Cliente vinculado: {issue.client_name||'Sem vínculo'}</p>
      <Field label="Buscar cliente por CNPJ ou razão social"><input value={search} onChange={e=>{setSearch(e.target.value);setClient(null);}}/></Field>
      {search.trim()&&<Result q={clients}>{d=><Field label="Vínculo após revisão"><select value={client?.id??''} onChange={e=>setClient(d.items.find((c:Row)=>c.id===e.target.value)??null)}>
        <option value="">Manter vínculo atual</option>{d.items.map((c:Row)=><option key={c.id} value={c.id}>{c.legal_name} · {c.cnpj_display}</option>)}
      </select></Field>}</Result>}</>}
    <Field label="Justificativa"><textarea required maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)}/></Field>
    <Button busy={busy} disabled={!reason.trim()}>Confirmar revisão</Button>
  </form></Modal>;
}

export function SchedulingQuality() {
  const {user}=usePortal();
  const {params,set,page}=useFilters();
  const status=params.get('status')||'pending',kind=params.get('kind')||'';
  const q=useRead('scheduling-quality?'+new URLSearchParams({status,page:String(page),...(kind?{kind}:{})}));
  const [issue,setIssue]=useState<Row|null>(null);
  return <><Head title="Qualidade dos dados"/>
    <div className="ssa-actions"><Field label="Status de revisão"><select value={status} onChange={e=>set('status',e.target.value)}>
      <option value="pending">Pendentes</option><option value="reviewed">Revisados</option></select></Field>
    <Field label="Tipo de inconsistência"><select value={kind} onChange={e=>set('kind',e.target.value)}>
      <option value="">Todos</option>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field></div>
    <Result q={q}>{d=><><Grid rows={d.items} cols={[
      ['Registro','reference'],['Tipo',r=>labels[r.kind]],['Severidade','severity'],['Evidência','evidence'],
      ['Cliente','client_name'],['Responsável','responsible'],
      ...(status==='reviewed'?[['Revisado em',(r:Row)=>stamp(r.reviewed_at)],['Justificativa','reason']] as Col[]:
        can(user,'operational','approve')?[['Revisão',(r:Row)=><Button variant="ghost" onClick={()=>setIssue(r)}>Revisar</Button>]] as Col[]:[])
    ]}/><Pager page={page} size={d.pageSize} total={d.total} set={p=>set('page',String(p))}/></>}</Result>
    {issue&&<Review issue={issue} close={()=>setIssue(null)}/>}</>;
}
