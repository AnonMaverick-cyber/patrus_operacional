import {UnshippedAge,UnshippedOrderNote} from './UnshippedAge';
import {unshippedReportColumns,UnshippedReportTotals} from './UnshippedReport';
import {useState,type ReactNode} from 'react';
import {api,can} from '../api';
import {usePortal} from '../App';
import {Button,Field} from '../ui';
import {Grid,Pager,Result,stamp,useRead,useWrite,type Col,type Row} from './common';

export const caseTabs={overview:'Visão Geral',queue:'Não Embarcados',treatments:'Tratativas',location:'Localização',audit:'Auditoria',history:'Histórico e Resolvidos',imports:'Importações'};
type CaseTab=Exclude<keyof typeof caseTabs,'queue'|'imports'>;
const metrics:Record<string,string>={
  sumVolumes:'Documentos que compõem os volumes',sumWeight:'Documentos que compõem o peso',sumValue:'Documentos que compõem o valor total',sumFreight:'Documentos que compõem o frete',current:'Documentos na consulta',cte:'CT-e',rps:'RPS',delayed:'Atrasados',transfer:'Aguardando transferência',travel:'Aguardando viagem',
  noDestination:'Sem destino',noRoute:'Rota vazia ou a definir',matched:'Com correspondência',unmatched:'Sem correspondência',ambiguous:'Correspondência ambígua',
  searching:'Em busca física',located:'Localizados',partial:'Localizados parcialmente',missing:'Não localizados após busca',
  pending:'Tratativas pendentes',overdue:'Tratativas vencidas',auditing:'Encaminhados para auditoria',resolved:'Resolvidos',absent:'Ausentes na última consulta',recurrent:'Reincidentes',
};
const sections:Record<CaseTab,string[]>={
  overview:['current','cte','rps','delayed','transfer','travel','noDestination','noRoute'],
  treatments:['pending','overdue','auditing','resolved'],location:['searching','located','partial','missing'],
  audit:['matched','unmatched','ambiguous','auditing'],history:['absent','recurrent','resolved'],
};
function matchLabel(r:Row){
  return r.matches>1?'Ambígua':r.matches===0?'Sem correspondência':r.historical?'Histórica':'Encontrada';
}
export function UnshippedCases({tab,open,chart}:{tab:CaseTab;open:(path:string)=>void;chart:(groups:Row[])=>ReactNode}){
  const {user}=usePortal();
  const team=useRead('imports/unshipped/team',can(user,'operational','edit'));
  const [page,setPage]=useState(1),[metric,setMetric]=useState(''),[filters,setFilters]=useState<Record<string,string>>({});
  const q=useRead('imports/unshipped/cases?'+new URLSearchParams({...filters,tab,page:String(page),metric}));
  const [selected,setSelected]=useState<string[]>([]);
  const rowKey=(r:Row)=>r.run_id+':'+r.line;
  const {busy,run}=useWrite();
  const [hidden,setHidden]=useState<string[]>(()=>{try{return JSON.parse(localStorage.getItem('unshipped-columns:'+tab)||'[]')}catch{return []}});
  const sensitive=['ADMIN','SUPERADMIN','SUPERVISOR'].includes(user.role);
  const openDocument=(r:Row)=>open('imports/unshipped/'+r.run_id+'/rows/'+r.line);
  const doc:Col=['Documento',r=><button type="button" className="text-button" onClick={()=>openDocument(r)}>{r.type} {r.number}<small>Série {r.series||'—'}</small></button>];
  const identification:Col[]=[doc,...(sensitive?[['Nota fiscal',r=>r.invoice_numbers||'Não informada']] as Col[]:[]),['Desde a emissão',r=><UnshippedAge days={r.emission_days}/>]];
  const columns:Record<CaseTab,Col[]>={
    overview:[...unshippedReportColumns(sensitive,openDocument),['Filial atual','branch'],['Status Benner','status'],['Tratativa',r=>r.state||'Pendente de análise']],
    treatments:[...identification,['Situação',r=>r.state||'Pendente de análise'],['Registrado por','assignee'],['Encaminhado para','delegate'],['Prioridade','priority'],['Prazo','due'],['Observação','note'],['Critérios de prioridade','signals'],['Atualização',r=>stamp(r.recorded_at)]],
    location:[...identification,['Filial na consulta','branch'],['Filial no Resumo','operational_branch'],['Viagem atual','trip'],['Nível de localização',r=>r.physical_state||(r.state==='Em investigação'||r.state==='Em busca física'?'Em investigação':r.trip||r.trip_number?'Viagem vinculada':r.operational_branch||r.branch?'Localização sistêmica disponível':'Sem informação')],['Local conferido','location'],['Volumes na consulta','volumes'],['Localizados na busca','located'],['Conferido por','confirmed_by'],['Última conferência',r=>stamp(r.confirmed_at)]],
    audit:[...identification,['Filial atual','branch'],['Destino','destination'],['Conciliação',matchLabel],['Status na consulta','status'],['Status no Resumo','operational_status'],['Data do Resumo',r=>stamp(r.reference_at)],['Ocorrência operacional','occurrence'],['Data da ocorrência','occurrence_at'],...(sensitive?[['Usuário alterou','modified'],['Usuário incluiu','created'],['Responsável pela ocorrência','owner']] as Col[]:[]),['Classificação','classification'],['Registrado por','assignee'],['Encaminhado para','delegate']],
    history:[...identification,['Presença',r=>r.present?'Na consulta':'Ausente na última importação — aguardando validação'],['Reincidente',r=>r.recurrent?'Sim':'Não'],['Primeira observação',r=>stamp(r.first_seen)],['Última observação',r=>stamp(r.last_seen)],['Tratativa',r=>r.state||'Pendente de análise'],['Registrado por','assignee']],
  };
  const selectable=tab==='treatments'&&can(user,'operational','edit');
  const visibleSelected:Row[]=(q.data?.items||[]).filter((r:Row)=>r.present&&selected.includes(rowKey(r)));
  const cols=columns[tab].filter(([label])=>!hidden.includes(label));
  if(selectable)cols.unshift(['Selecionar',r=><input type="checkbox" aria-label={'Selecionar documento '+r.number} disabled={!r.present} checked={selected.includes(rowKey(r))} onChange={e=>setSelected(e.target.checked?[...selected,rowKey(r)]:selected.filter(key=>key!==rowKey(r)))}/>]);
  return <section className="case-console"><header className="ne-case-heading"><div><span className="ne-eyebrow">ACOMPANHAMENTO OPERACIONAL</span><h2>{caseTabs[tab]}</h2><p>{({overview:'Uma visão da consulta, dos prazos e dos destinos.',treatments:'Registre providências, acompanhe os prazos e consulte quem realizou cada ação.',location:'Separe a informação do sistema da conferência física da mercadoria.',audit:'Compare as fontes e investigue os documentos sem correspondência.',history:'Consulte resoluções e mudanças observadas entre as publicações.'})[tab]}</p></div></header><details className="ne-case-filter"><summary>Pesquisar e filtrar{Object.values(filters).filter(Boolean).length?' · '+Object.values(filters).filter(Boolean).length+' filtros ativos':''}</summary><form className="case-filters" onSubmit={e=>{e.preventDefault();setFilters(Object.fromEntries(new FormData(e.currentTarget)) as Record<string,string>);setPage(1);setSelected([]);}}>
    <Field label="Nº do CT-e ou da RPS"><input name="document" type="search"/></Field>
    {sensitive&&<><Field label="Nota fiscal"><input name="invoice" type="search"/></Field><Field label="Remetente"><input name="sender"/></Field><Field label="Destinatário"><input name="recipient"/></Field></>}<Field label="Série"><input name="series"/></Field><Field label="Tipo de documento"><input name="type"/></Field><Field label="Filial atual"><input name="branch"/></Field>
    <Field label="Filial destino"><input name="destination"/></Field><Field label="Status do Benner"><input name="status"/></Field>{sensitive&&<Field label="Filial atual no Resumo"><input name="branchCurrent"/></Field>}
    {tab==='audit'?<><Field label="Número da viagem"><input name="trip"/></Field><Field label="Viagem atual"><input name="tripCurrent"/></Field>{sensitive&&<><Field label="Usuário alterou"><input name="modified"/></Field><Field label="Usuário incluiu"><input name="created"/></Field><Field label="Responsável pela ocorrência"><input name="owner"/></Field></>}<Field label="Ocorrência"><input name="occurrence"/></Field><Field label="Classificação de responsabilidade"><input name="classification"/></Field><Field label="Data da ocorrência"><input name="date" type="date"/></Field></>:<Field label="Encaminhado para"><input name="responsible"/></Field>}
    <Button>Pesquisar</Button><Button type="reset" variant="ghost" onClick={()=>{setFilters({});setMetric('');setPage(1);setSelected([]);}}>Limpar</Button></form></details>
    <Result q={q}>{d=><><div className="case-metrics" data-section={tab}>{sections[tab].map(key=><button type="button" aria-pressed={metric===key} key={key} onClick={()=>{setMetric(metric===key?'':key);setPage(1);setSelected([]);}}><strong>{Number(d.summary[key]).toLocaleString('pt-BR')}</strong>{metrics[key]}</button>)}</div>
    {tab==='overview'&&<dl className="case-totals">{Object.entries({volumes:'Volumes',weight:'Peso informado',value:'Valor total informado',freight:'Frete informado'}).filter(([key])=>Object.hasOwn(d.summary,key)).map(([key,label])=><div key={key}><dt><button type="button" className="text-button" onClick={()=>{setMetric(({volumes:'sumVolumes',weight:'sumWeight',value:'sumValue',freight:'sumFreight'} as Record<string,string>)[key]);setPage(1);}}>{label}</button></dt><dd>{d.summary[key]==null?'—':Number(d.summary[key]).toLocaleString('pt-BR',{maximumFractionDigits:8})}</dd></div>)}</dl>}
    <details className="case-columns"><summary>Colunas da tabela</summary>{columns[tab].filter(([label])=>label!=='Nº CT-e / RPS'&&label!=='Documento').map(([label])=><label key={label}><input type="checkbox" checked={!hidden.includes(label)} onChange={e=>{const next=e.target.checked?hidden.filter(h=>h!==label):[...hidden,label];setHidden(next);try{localStorage.setItem('unshipped-columns:'+tab,JSON.stringify(next))}catch{}}}/>{label}</label>)}</details>
    {selectable&&visibleSelected.length>0&&<form className="case-filters" onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const values=Object.fromEntries(new FormData(form));const rows=visibleSelected;void run(async()=>{await api('/ssa/imports/unshipped/'+rows[0].run_id+'/bulk',{method:'POST',body:JSON.stringify({...values,lines:rows.map(r=>r.line)})});setSelected([]);},'Tratativas registradas.');}}>
      <Field label="Situação para os selecionados"><select name="state">{['Em investigação','Em busca física','Aguardando validação','Aguardando retorno de filial'].map(s=><option key={s}>{s}</option>)}</select></Field>
      <Field label="Observação do lote"><input name="note" required maxLength={2000}/></Field><Field label="Encaminhar próxima ação para"><select name="delegateId"><option value="">Sem encaminhamento</option>{team.data?.map((u:Row)=><option key={u.id} value={u.id}>{u.name}</option>)}</select></Field><Button busy={busy}>Registrar em {visibleSelected.length} {visibleSelected.length===1?'documento':'documentos'}</Button></form>}
    {metric&&<h3>{metrics[metric]}</h3>}<UnshippedOrderNote/>
    {tab==='overview'&&<UnshippedReportTotals total={d.total} volumes={d.volumes} cargoValue={d.cargo_value}/>}
    <Grid rows={d.items} cols={cols} empty="Nenhum documento nesta seleção."/><Pager page={page} set={n=>{setPage(n);setSelected([]);}} size={30} total={d.total}/>
    {tab==='overview'&&chart(d.groups)}
    </>}</Result></section>;
}
