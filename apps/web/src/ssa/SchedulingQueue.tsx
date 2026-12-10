import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { usePortal } from '../App';
import { can, save } from '../api';
import { Button, Field, Modal } from '../ui';
import { Grid, Head, Pager, Result, dayLabel, root, useRead, type Col, type Row } from './common';
import { SchedulingWork } from './SchedulingWork';

import { AdvancedQueueFilters, SavedQueueFilters } from './SchedulingQueueFilters';

const exportKeys:Record<string,string[]> = {
  Documento:['type','number'], Destinatário:['recipient'], CNPJ:['cnpj'], 'Cliente agendado':['customerName'],
  Unidade:['unit'], Emissão:['issuedAt'], Série:['series'], Ocorrência:['occurrence'],
  'Usuário que alterou':['sourceUser'], Previsão:['dueAt'], Status:['statusLabel'], Responsável:['ownerName'],
  'Chave CT-e':['accessKey'],
};
const types:Record<string,string>={CTE:'CT-e',RPS:'RPS',OTHER:'Outro',UNKNOWN:'Sem identificação'};
const matching:Record<string,string>={identified:'Identificado',unregistered:'Não cadastrado',invalid:'CNPJ inválido',missing:'CNPJ ausente'};
export function SchedulingQueue() {
  const {user}=usePortal();
  const [params,setParams]=useSearchParams();
  const [document,setDocument]=useState<Row|null>(null);
  const query=useRead('scheduling-queue?'+params);
  const columnKey='scheduling-columns:'+user.branchId+':'+user.id;
  const [hidden,setHidden]=useState<string[]>(()=>{
    try {
      const saved=JSON.parse(localStorage.getItem(columnKey)||'null');
      if(Array.isArray(saved))return saved.filter(v=>typeof v==='string');
    } catch {}
    return ['Unidade','Emissão','Série'];
  });
  function setColumns(values:string[]) {
    setHidden(values);
    try { localStorage.setItem(columnKey,JSON.stringify(values)); }
    catch { setNotice('O navegador bloqueou o armazenamento das colunas.'); }
  }
  const [notice,setNotice]=useState('');
  const [selection,setSelection]=useState<Map<string,number>>(new Map());
  const [confirmClear,setConfirmClear]=useState(false),[clearing,setClearing]=useState(false);
  async function clearSelected(){
    setClearing(true);
    const failed=new Map<string,number>();
    let error='';
    for(const [id,version] of selection){
      try{await save('/ssa/scheduling-work/'+id,{action:'clear',version});}
      catch(failure){failed.set(id,version);error=failure instanceof Error?failure.message:'Falha ao atualizar documento.';}
    }
    setNotice('Status limpos: '+(selection.size-failed.size)+'.'+(failed.size?' Pendentes: '+failed.size+'. '+error:''));
    setSelection(new Map());setClearing(false);setConfirmClear(false);void query.refetch();
  }
  function filter(key:string,value:string) {
    setParams(previous=>{
      const next=new URLSearchParams(previous);
      if(key!=='page')next.delete('page');
      if(value)next.set(key,value);else next.delete(key);
      return next;
    },{replace:true});
  }
  function select(key:string,label:string,options:Record<string,string>,placeholder='Todos') {
    return <Field label={label}><select value={params.get(key)||''} onChange={event=>filter(key,event.target.value)}>
      <option value="">{placeholder}</option>
      {Object.entries(options).map(([value,name])=><option key={value} value={value}>{name}</option>)}
    </select></Field>;
  }
  const columns:Col[]=[
    ['Documento',r=><button type="button" onClick={()=>setDocument(r)}>{types[r.type]} {r.number}</button>],
    ['Destinatário','recipient'],['CNPJ','cnpj'],['Cliente agendado',r=>r.customerName||matching[r.match]],
    ['Unidade','unit'],['Emissão',r=>dayLabel(r.issuedAt)],['Série','series'],
    ['Ocorrência','occurrence'],['Usuário que alterou','sourceUser'],['Previsão',r=>dayLabel(r.dueAt)],
    ['Status',r=>r.statusLabel||r.status||'Sem status'],['Responsável',r=>r.ownerName||'Disponível'],
  ];
  const optionalColumns=columns.slice(1).map(([label])=>label);
  if(can(user,'operational','approve')&&can(user,'operational','treat'))columns.unshift(['Selecionar',r=>
    <input type="checkbox" aria-label={'Selecionar '+r.number} disabled={!r.status||clearing}
      checked={selection.has(r.id)} onChange={e=>{
        const next=new Map(selection);
        if(e.target.checked)next.set(r.id,r.version);else next.delete(r.id);
        setSelection(next);
      }}/>]);
  if(params.get('includeAccessKey')==='1')columns.push(['Chave CT-e','accessKey']);
  const visibleColumns=columns.filter(([label])=>!optionalColumns.includes(label)||!hidden.includes(label));
  const exportParams=new URLSearchParams(params);
  exportParams.set('columns',visibleColumns.flatMap(([label])=>exportKeys[label]||[]).join(','));
  return <><Head title="Documentos e tratativas" sub="Documentos ativos da última base publicada e acompanhamento da equipe.">
    {can(user,'operational','export')&&<>
      <a href={'/api/ssa/scheduling-queue/export?'+exportParams}>Exportar consulta em CSV</a>
      <a href={'/api/ssa/scheduling-queue/export.xlsx?'+exportParams}>Exportar Excel</a>
    </>}
  </Head>
    <section className="panel ssa-block">
      <form className="ssa-toolbar" key={params.get('q')} onSubmit={e=>{e.preventDefault();filter('q',String(new FormData(e.currentTarget).get('q')||'').trim());}}>
        <Field label="Documento, destinatário, CNPJ ou usuário"><input name="q" maxLength={250} defaultValue={params.get('q')||''}/></Field>
        <Button type="submit">Buscar</Button>
      </form>
      <div className="ssa-toolbar">
        {select('type','Tipo documental',types)}
        {select('programmed','Entrega programada',{all:'Incluir programadas',only:'Somente programadas'},'Excluir programadas')}
        {select('sourceUserRule','Regra do usuário',{SIM:'Incluídos',NAO:'Excluídos',UNCLASSIFIED:'Sem classificação'})}
        {select('ownerId','Responsável',Object.fromEntries((query.data?.owners||[]).map((r:Row)=>[r.id,r.name])))}
        {select('match','Vínculo com cliente',matching)}
        {select('queue','Fila',{mine:'Minhas tratativas',others:'Em tratativa por outros',team:'Da equipe',available:'Disponíveis',completed:'Concluídos'})}
        {select('status','Status',Object.fromEntries((query.data?.statuses||[]).map((v:string)=>[v,query.data?.statusLabels?.[v] ?? v])))}
        {select('sort','Ordenar por',{number:'Número',recipient:'Destinatário',issuedAt:'Emissão',dueAt:'Previsão',sourceUser:'Usuário de origem'},'Tipo documental')}
        {select('direction','Ordem',{desc:'Decrescente'},'Crescente')}
        {['ADMIN','SUPERADMIN','SUPERVISOR'].includes(user.role)&&<label><input type="checkbox" checked={params.get('includeAccessKey')==='1'} onChange={e=>filter('includeAccessKey',e.target.checked?'1':'')}/> Mostrar chave CT-e</label>}
        <Button variant="ghost" onClick={()=>setParams({})}>Limpar filtros</Button>
      </div>
      <details><summary>Filtros avançados</summary>
        <AdvancedQueueFilters key={params.toString()} params={params} apply={setParams} users={query.data?.sourceUsers||[]}/>
      </details>
      <details><summary>Selecionar colunas</summary><div className="ssa-toolbar">
        {optionalColumns.map(label=><label key={label}><input type="checkbox" checked={!hidden.includes(label)}
          onChange={e=>setColumns(e.target.checked?hidden.filter(v=>v!==label):[...hidden,label])}/>{label}</label>)}
      </div></details>
      <SavedQueueFilters params={params} apply={setParams} hiddenColumns={hidden} setColumns={setColumns}/>
    </section>
    {notice&&<p role="status">{notice}</p>}
    {selection.size>0&&<div className="ssa-actions"><Button onClick={()=>setConfirmClear(true)}>Limpar status de {selection.size} selecionado(s)</Button>
      <Button variant="ghost" onClick={()=>setSelection(new Map())}>Desmarcar todos</Button></div>}
    {confirmClear&&<Modal title="Confirmar limpeza de status" onClose={()=>{if(!clearing)setConfirmClear(false);}}>
      <p>Limpar o status dos {selection.size} documentos selecionados, incluindo os de outras páginas? O histórico e o responsável serão preservados.</p>
      <Button busy={clearing} onClick={()=>void clearSelected()}>Confirmar limpeza</Button>
    </Modal>}
    <Result q={query}>{data=><>
      <div className="ssa-actions">{['CTE','RPS'].map(t=><Button key={t} variant="secondary" onClick={()=>filter('type',t)}>{types[t]} · {data.indicators[t.toLowerCase()]}</Button>)}</div>
      <Grid rows={data.items} cols={visibleColumns} sticky/>
      <Pager page={data.page} total={data.total} size={data.pageSize} set={n=>filter('page',String(n))}/>
    </>}</Result>
    {document&&<Modal title={types[document.type]+' '+document.number} wide onClose={()=>setDocument(null)}>
      <Link to={root+'documentos/'+document.id}>Ficha do documento</Link>
      <SchedulingWork documentId={document.id} />
    </Modal>}
  </>;
}
