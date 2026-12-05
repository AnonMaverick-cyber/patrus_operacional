import {useState} from 'react';
import './unshipped.css';
import {Link} from 'react-router-dom';
import {api,can} from '../api';
import {usePortal} from '../App';
import {Button,Field,Modal} from '../ui';
import {Grid,Pager,Result,root,useRead,useWrite,type Row} from './common';

const rules:Record<string,string>={AUD001:'Embarque registrado com transferência pendente',AUD002:'Sem ocorrência informada',AUD003:'Zero volumes',AUD004:'Sem previsão',AUD005:'Atraso informado',AUD006:'Rota a definir',AUD007:'Sem rota',AUD008:'Sem filial de destino',AUD009:'Data de baixa não informada',AUD010:'Sem data da última transferência',AUD011:'Transferência anterior à emissão',AUD012:'Movimentação acima do limite configurado'};

function ImportHistory(){
  const [page,setPage]=useState(1),[id,setId]=useState('');
  const list=useRead('imports/unshipped/runs?page='+page),report=useRead('imports/unshipped/runs/'+id,!!id);
  return <><Result q={list}>{d=><><Grid rows={d.runs} cols={ [['Arquivo',r=><button type="button" className="text-button" onClick={()=>setId(r.id)}>{r.filename}</button>],['Documentos','documents'],['Erros','errors'],['Situação',r=>r.published_at?'Publicado':r.errors?'Requer correção':'Prévia']] }/>
    <Button variant="ghost" disabled={page===1} onClick={()=>setPage(page-1)}>Anterior</Button><Button variant="ghost" disabled={d.runs.length<20} onClick={()=>setPage(page+1)}>Próxima</Button></>}</Result>
    {id&&<Modal wide title="Relatório de importação" onClose={()=>setId('')}><Result q={report}>{d=><><p>{d.filename} · {d.report.documents} documentos · {d.report.footers} rodapés</p><p>SHA-256 <code style={{overflowWrap:'anywhere'}}>{d.hash}</code></p>
    <p>{d.report.errors.length?d.report.errors.join(' · '):'Totais reconciliados'}</p><Grid rows={d.report.schema} cols={ [['Coluna','original'],['Campo','field'],['Preenchidos','filled'],['Vazios','empty'],['Distintos','distinct']] }/>
    {Object.entries(d.report.newValues||{}).map(([field,values])=>Array.isArray(values)&&values.length>0&&<p key={field}>Novos valores em {d.report.schema.find((c:Row)=>c.field===field)?.original}: {values.join(', ')}</p>)}</>}</Result></Modal>}
  </>;
}
function ColumnMapping(){
  const q=useRead('imports/unshipped/mapping'),{busy,run}=useWrite();
  return <details><summary>Mapeamento de colunas e limite de movimentação</summary><Result q={q}>{d=><><form className="ssa-form" onSubmit={e=>{
    e.preventDefault();const form=e.currentTarget;const body=JSON.stringify(Object.fromEntries(new FormData(form)));
    void run(async()=>{await api('/ssa/imports/unshipped/mapping',{method:'POST',body});form.reset();},'Mapeamento salvo. Selecione novamente o arquivo para validar.');
  }}><Field label="Cabeçalho recebido"><input name="source" required maxLength={160} list="unshipped-aliases"/></Field>
  <datalist id="unshipped-aliases">{Object.keys(d.aliases).map(k=><option key={k} value={k}/>)}</datalist>
  <Field label="Campo correspondente"><select name="target">{d.headers.map((k:string)=><option key={k}>{k}</option>)}<option value="">Remover mapeamento</option></select></Field>
  <Button busy={busy}>Salvar mapeamento</Button>{Object.entries(d.aliases).map(([k,v])=><p key={k}>{k} → {String(v)}</p>)}</form>
  <form className="ssa-form" onSubmit={e=>{e.preventDefault();const hours=Number(new FormData(e.currentTarget).get('hours'));void run(()=>api('/ssa/imports/unshipped/settings/staleness',{method:'POST',body:JSON.stringify({hours})}),'Limite salvo para as próximas importações.');}}>
    <Field label="Conferir movimentações acima de (horas)"><input name="hours" type="number" min={1} max={8760} required defaultValue={d.staleHours}/></Field><Button busy={busy}>Salvar limite</Button></form></>}</Result></details>;
}
export function UnshippedUpload(){
  const {user}=usePortal();
  const [preview,setPreview]=useState<Row|null>(null);
  const [history,setHistory]=useState(false);
  const [coverage,setCoverage]=useState('');
  const {busy,run}=useWrite();
  return <details className="panel ssa-block"><summary>Importar Não Embarcados</summary>
    <Field label="Arquivo Benner · aba Consulta"><input type="file" accept=".xlsx" disabled={busy} onChange={e=>{
      const file=e.target.files?.[0];e.target.value='';setPreview(null);
      if(file)void run(async()=>{const body=new FormData();body.append('file',file);
        setPreview(await api('/ssa/imports/unshipped/preview',{method:'POST',body}));});
    }}/></Field>
    {busy&&<p role="status">Processando…</p>}
    {preview&&<><p>{preview.documents} documentos · {preview.totals.volume_count} volumes · {preview.footers} linhas de rodapé</p>
      {!!preview.missing?.length&&<p>Campos ausentes: {preview.missing.join(', ')}</p>}{!!preview.schemaChanges?.length&&<details open><summary>Mudanças desde a consulta publicada</summary><ul>{preview.schemaChanges.map((v:string)=><li key={v}>{v}</li>)}</ul></details>}<details><summary>Conferir as {preview.schema.length} colunas</summary><Grid rows={preview.schema} cols={ [['Coluna','original'],['Campo',r=>r.field||'Adicional'],['Preenchidos','filled'],['Vazios','empty'],['Distintos','distinct']] }/></details>
      <Field label="Cobertura da consulta (filial, período e filtros do Benner)"><input value={coverage} maxLength={180} onChange={e=>setCoverage(e.target.value)}/></Field>{preview.errors.length?<ul>{preview.errors.map((e:string,i:number)=><li key={i}>{e}</li>)}</ul>:<Button busy={busy} disabled={coverage.trim().length<3} onClick={()=>void run(async()=>{
        await api('/ssa/imports/unshipped/'+preview.id+'/publish',{method:'POST',body:JSON.stringify({coverage})});setPreview(null);
      },'Consulta de Não Embarcados publicada.')}>Publicar esta consulta</Button>}
    </>}
    <details onToggle={e=>setHistory(e.currentTarget.open)}><summary>Histórico de importações</summary>{history&&<ImportHistory/>}</details>{['ADMIN','SUPERADMIN'].includes(user.role)&&<ColumnMapping/>}<Link to={root+'transferencias#nao-embarcados'}>Consultar Não Embarcados</Link>
  </details>;
}
function DocumentInspection({path,close}:{path:string;close:()=>void}){
  const q=useRead(path),{user}=usePortal(),{busy,run}=useWrite();
  return <Modal wide title="Documento de Não Embarcados" onClose={close}><Result q={q}>{d=><>
    <dl className="ops-trip-details">{Object.entries(d.fields as Record<string,string|null>).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v??'—'}</dd></div>)}</dl>
    <h3>Prazo e movimentação</h3><p>{d.indicators.deadline_classification} · Última movimentação: {d.indicators.data_freshness}</p><p>Atraso informado: {d.indicators.source_delay_days??'—'} · Dias completos de atraso pelo relógio do portal: {d.indicators.delay_calculated_by_portal??'—'}</p><h3>Resumo de Entregas</h3>{d.related?<p><Link to={root+'documentos/'+d.related.id}>Consultar documento relacionado</Link> · {d.related.trip||'Viagem não informada'} · {[d.related.trailer,d.related.second_trailer].filter(Boolean).join(' / ')||'Carreta não informada'}</p>:<p>Sem correspondência única pela chave composta.</p>}<h3>Observações do portal</h3>{d.observations.map((o:Row)=><div key={o.published_at}><p>{new Date(o.published_at).toLocaleString('pt-BR',{timeZone:'America/Bahia'})} · {({new:'Identificado na consulta',changed:'Alteração observada',absent:'Ausente na consulta'} as Record<string,string>)[o.kind]}</p>{o.changes.length>0&&<Grid rows={o.changes} cols={ [['Campo','field'],['Antes','before'],['Depois','after']] }/>}</div>)}
    <h3>Tratativas</h3>{d.actions.map((a:Row,i:number)=><p key={i}>{a.rule} · {a.state} · {a.name} · {a.note}</p>)}
    {can(user,'operational','edit')&&d.rules.some((r:string)=>r!=='AUD009')&&<form className="ssa-form" onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const body=JSON.stringify(Object.fromEntries(new FormData(form)));void run(async()=>{await api('/ssa/'+path+'/actions',{method:'POST',body});form.reset();},'Tratativa registrada.');}}>
    <Field label="Critério"><select name="rule">{d.rules.filter((r:string)=>r!=='AUD009').map((r:string)=><option key={r} value={r}>{rules[r]}</option>)}</select></Field>
    <Field label="Situação"><select name="state">{['Novo','Em análise','Aguardando conferência física','Aguardando atualização do Benner','Aguardando retorno','Resolvido','Justificado','Reaberto'].map(s=><option key={s}>{s}</option>)}</select></Field>
    <Field label="Observação"><textarea name="note" maxLength={2000} required/></Field><Button busy={busy}>Registrar tratativa</Button></form>}
  </>}</Result></Modal>;
}
function Breakdown({groups}:{groups:Row[]}){
  const [dimension,setDimension]=useState('document_status'),[unit,setUnit]=useState('documents');
  const labels:Record<string,string>={document_status:'Status do documento',latest_occurrence:'Última ocorrência',origin_branch:'Origem',destination_branch:'Destino',destination_state:'UF',destination_city:'Município',operational_route:'Rota',document_type:'Tipo de documento'};
  const selected=groups.filter(g=>g.dimension===dimension).sort((a,b)=>Number(b[unit])-Number(a[unit]));
  const max=Math.max(1,...selected.map(g=>Number(g[unit])||0));
  return <section className="panel ssa-block"><div className="ssa-toolbar">
    <Field label="Agrupar por"><select value={dimension} onChange={e=>setDimension(e.target.value)}>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field>
    <Field label="Medida"><select value={unit} onChange={e=>setUnit(e.target.value)}><option value="documents">Documentos</option><option value="volumes">Volumes</option></select></Field></div>
    <ul className="unshipped-breakdown">{selected.map(g=><li key={g.label}><span>{g.label}</span><meter aria-label={g.label} value={Number(g[unit])||0} max={max}/><b>{g[unit]??'—'}</b></li>)}</ul></section>;
}
export function UnshippedPanel(){
  const {user}=usePortal();
  const [search,setSearch]=useState(''),[rule,setRule]=useState(''),[page,setPage]=useState(1);
  const [filters,setFilters]=useState<Record<string,string>>({});
  const [detail,setDetail]=useState('');
  const query=useRead('imports/unshipped/current?'+new URLSearchParams({...filters,q:search,rule,page:String(page)}));
  return <section className="panel ssa-block" id="nao-embarcados"><h2>Não Embarcados</h2>{detail&&<DocumentInspection path={detail} close={()=>setDetail('')}/>}
    <Result q={query}>{d=>!d?.id?<p>Nenhuma consulta publicada. {can(user,'operational','import')&&<Link to={root+'importacoes'}>Importar planilha</Link>}</p>:<>
      <div className="ssa-toolbar"><Field label="Documento, série, filial atual, rota ou status"><input type="search" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/></Field>
      <Field label="Critério de conferência"><select value={rule} onChange={e=>{setRule(e.target.value);setPage(1);}}><option value="">Todos</option>{Object.entries(rules).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field></div>
      <details><summary>Filtros combinados</summary><form className="ssa-form" onSubmit={e=>{e.preventDefault();setFilters(Object.fromEntries(Array.from(new FormData(e.currentTarget),([k,v])=>[k,String(v)]).filter(([,v])=>v)));setPage(1);}}>
      {Object.entries({document_number:'Documento',document_series:'Série',document_type:'Tipo',document_status:'Status',latest_occurrence:'Última ocorrência',origin_branch:'Filial de origem',current_branch:'Filial atual',destination_branch:'Filial de destino',destination_city:'Município',destination_state:'UF',operational_route:'Rota operacional',label_route:'Rota etiqueta',...(['ADMIN','SUPERADMIN','SUPERVISOR'].includes(user.role)?{invoice_numbers:'Nota fiscal',sender_name:'Remetente',recipient_name:'Destinatário',service_customer:'Tomador'}:{})}).map(([k,label])=><Field key={k} label={label}><input name={k} maxLength={160} defaultValue={filters[k]}/></Field>)}
      {Object.entries({issued_at:'Emissão',last_movement_at:'Movimentação',expected_delivery_at:'Previsão',source_delay_days:'Dias de atraso',volume_count:'Volumes'}).flatMap(([k,label])=>['from','to'].map(bound=><Field key={k+bound} label={label+(bound==='from'?' de':' até')}><input type={k.endsWith('_at')?'date':'number'} name={k+'_'+bound} defaultValue={filters[k+'_'+bound]}/></Field>))}
      <Button>Aplicar filtros</Button><button className="btn secondary" type="reset" onClick={e=>{for(const item of Array.from(e.currentTarget.form?.elements||[]))if(item instanceof HTMLInputElement)item.defaultValue='';setFilters({});setSearch('');setRule('');setPage(1);}}>Limpar filtros</button></form></details>
      <p>Cobertura: {d.coverage} · {d.comparison?.new||0} novos · {d.comparison?.changed||0} alterados · {d.comparison?.absent||0} ausentes na consulta</p><p>{d.total} documentos · {d.volumes??'—'} volumes</p>
      <Breakdown groups={d.groups}/><details><summary>Auditoria e situação das tratativas</summary><Grid rows={d.auditSummary} cols={ [['Situação','state'],['Critérios acionados','findings'],['Documentos distintos nesta situação','documents']] }/></details><Grid rows={d.items.map((r:Row)=>({...r.data,line:r.line,id:r.document_key,rules:r.rules}))} cols={ [['Documento',r=><button type="button" className="text-button" onClick={()=>setDetail('imports/unshipped/'+d.id+'/rows/'+r.line)}>{r.document_number}</button>],['Série','document_series'],['Tipo','document_type'],['Filial atual','current_branch'],['Destino','destination_branch'],['Status','document_status'],['Volumes','volume_count'],['Última ocorrência','latest_occurrence'],['Conferência',r=><details><summary>{r.rules.length} critérios</summary>{r.rules.map((k:string)=><p key={k}>{rules[k]}</p>)}</details>]] }/>
      <Pager total={d.total} size={30} page={page} set={setPage}/>
    </>}</Result></section>;
}
