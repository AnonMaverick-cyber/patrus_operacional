import {useState,type ReactElement} from 'react';
import {Link} from 'react-router-dom';
import {usePortal} from '../App';
import {api,can,download,query,save} from '../api';
import {Button,Field,Modal} from '../ui';
import {Grid,Head,Pager,Result,root,stamp,useRead,useWrite,type Row} from './common';

const resource='scheduling-clients';
const base='/ssa/'+resource;
const statuses:Record<string,string>={ACTIVE:'Ativo',INACTIVE:'Inativo',SUSPENDED:'Suspenso'};
const labels:Record<string,string>={cnpj_display:'CNPJ',legal_name:'Razão social',trade_name:'Nome fantasia',client_code:'Código do cliente',economic_group:'Grupo econômico',unit:'Filial / unidade',status:'Situação',notes:'Observações'};
const kinds:Record<string,string>={new:'Novo',conflict:'Razão divergente',same:'Inalterado',invalid:'Inválido',duplicate:'Duplicado',ignored:'Fora da seleção'};
const show=(key:string,value:unknown)=>key==='status'?statuses[String(value)]||'—':String(value??'')||'—';

function ClientForm({client,close}:{client:Row|null;close:()=>void}) {
  const {run,busy}=useWrite();
  const [dirty,setDirty]=useState(false);
  return <Modal title={client?'Editar cliente':'Adicionar cliente'} onClose={close}><form className="ssa-form" data-unsaved={dirty} onChange={()=>setDirty(true)} onSubmit={e=>{
    e.preventDefault();
    const body=Object.fromEntries(new FormData(e.currentTarget));
    void run(async()=>{
      if(client) await save(base+'/'+client.id,{...body,version:client.version},'PATCH');
      else await save(base,body);
      close();
    },'Cadastro salvo.');
  }}>
    {Object.entries(labels).map(([key,label])=><Field key={key} label={label}>{key==='status'?
      <select name={key} defaultValue={client?.status??'ACTIVE'}>{Object.entries(statuses).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select>:
      key==='notes'?<textarea name={key} maxLength={4000} defaultValue={client?.[key]}/>:
      <input name={key==='cnpj_display'?'cnpj_normalized':key} defaultValue={client?.[key]} required={key==='cnpj_display'||key==='legal_name'} maxLength={key==='cnpj_display'?18:250}/>}</Field>)}
    <Button busy={busy}>Salvar cadastro</Button>
  </form></Modal>;
}

function ClientCard({id,close}:{id:string;close:()=>void}) {
  const {user}=usePortal();
  const {run,busy}=useWrite();
  const [restoring,setRestoring]=useState<number|null>(null);
  const [page,setPage]=useState(1);
  const q=useRead(resource+'/'+id+'?pageSize=10&page='+page);
  return <Modal title="Ficha do cliente" onClose={close} wide><Result q={q}>{({client,history})=>{
    const p=client.recipient_procedure;
    return <><h2>{client.legal_name}</h2><dl>{Object.entries(labels).map(([key,label])=><div key={key}><dt>{label}</dt><dd>{show(key,client[key])}</dd></div>)}</dl>
    <p>Cadastro {client.origin==='IMPORT'?'importado':'manual'} · Criado em {stamp(client.created_at)}</p>
    {p&&<section className="panel ssa-block"><h3>Procedimento do destinatário</h3><p>{p.name} · {p.sourceFile}</p>
      <dl>{Object.entries({'Procedimento':p.procedure,'Agendamento':p.schedulingRequired==null?'A homologar':p.schedulingRequired?'Necessário':'Dispensado','Endereço':p.agenda?.address,'Tipo de agenda':p.agenda?.contact,'Exigência da fonte':p.agenda?.requirement,'Canal':p.agenda?.channel}).filter(([,v])=>v).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{String(v)}</dd></div>)}</dl>
    </section>}
    <Link to={root+'agendamento/documentos?programmed=all&clientId='+encodeURIComponent(client.id)}>Ver documentos como destinatário</Link>
    <h3>Histórico cadastral</h3>{history.items.map((entry:Row)=><article key={entry.version} className="panel ssa-block">
      <strong>{entry.version===1?'Criação':'Alteração'} · {entry.actor}</strong><p>{stamp(entry.changed_at)} · {entry.filename||'Manual'}</p>
      {['ADMIN','SUPERADMIN'].includes(user.role)&&can(user,'operational','edit')&&entry.version<client.version&&(
        restoring===entry.version?<div className="ssa-actions"><p>Aplicar os dados da versão {entry.version} ao cadastro atual?</p>
          <Button busy={busy} onClick={()=>void run(async()=>{await save(base+'/'+id+'/restore',{version:client.version,sourceVersion:entry.version});setRestoring(null);},'Cadastro restaurado.')}>Confirmar restauração</Button>
          <Button disabled={busy} variant="ghost" onClick={()=>setRestoring(null)}>Cancelar</Button></div>
        :<Button variant="ghost" onClick={()=>setRestoring(entry.version)}>Restaurar versão {entry.version}</Button>)}
      <dl>{Object.entries(labels).filter(([k])=>entry.before_data?entry.before_data[k]!==entry.after_data[k]:Boolean(entry.after_data[k])).map(([k,l])=><div key={k}><dt>{l}</dt><dd>{entry.before_data&&<>{show(k,entry.before_data[k])} → </>}{show(k,entry.after_data[k])}</dd></div>)}</dl>
    </article>)}<Pager page={history.page} size={history.pageSize} total={history.total} set={setPage}/></>;
  }}</Result></Modal>;
}

function BatchReview({id,back}:{id:string;back:()=>void}) {
  const [page,setPage]=useState(1);
  const [selection,setSelection]=useState<Set<number>>(()=>new Set());
  const {run,busy}=useWrite();
  const q=useRead(resource+'/imports/'+id+'?pageSize=40&page='+page);
  function select(lines:number[],checked:boolean) {
    setSelection(current=>{
      const next=new Set(current);
      for(const line of lines) if(checked) next.add(line); else next.delete(line);
      return next;
    });
  }
  return <><Button variant="ghost" onClick={back}>Voltar aos lotes</Button><Result q={q}>{d=><>
    <h3>{d.filename}</h3><p>{d.applied_at?'Confirmado em '+stamp(d.applied_at):'Revise as divergências. A confirmação aplica as linhas marcadas em todas as páginas.'}</p>
    {!d.applied_at&&<Button variant="secondary" disabled={busy} onClick={()=>select(d.items.filter((r:Row)=>r.kind==='new').map((r:Row)=>r.line),true)}>Marcar novos desta página</Button>}
    <Grid rows={d.items} cols={[
      ['Selecionar',r=><input type="checkbox" aria-label={'Selecionar linha '+r.line} disabled={busy||!!d.applied_at||!['new','conflict'].includes(r.kind)} checked={d.applied_at?d.selected.includes(r.line):selection.has(r.line)} onChange={e=>select([r.line],e.target.checked)}/>],
      ['Linha','line'],['CNPJ','raw'],['Razão no arquivo','name'],['Razão cadastrada','previous'],['Resultado',r=>kinds[r.kind]],['Motivo','issue']
    ]}/><Pager page={page} size={d.pageSize} total={d.total} set={setPage}/>
    {!d.applied_at&&<Button busy={busy} disabled={!selection.size} onClick={()=>void run(async()=>{
      await save(base+'/imports/'+id+'/apply',{lines:[...selection]});
      setSelection(new Set());
    },'Seleção aplicada ao cadastro.')}>Confirmar seleção ({selection.size})</Button>}
  </>}</Result></>;
}

function ClientImports({close}:{close:()=>void}) {
  const [mode,setMode]=useState('file'),[batch,setBatch]=useState(''),[page,setPage]=useState(1);
  const {run,busy}=useWrite();
  const q=useRead(resource+'/imports?pageSize=10&page='+page,!batch);
  return <Modal title="Importar clientes agendados" onClose={close} wide>{batch?<BatchReview key={batch} id={batch} back={()=>setBatch('')}/>:<>
    <form className="ssa-form" onSubmit={e=>{
      e.preventDefault();
      const form=new FormData(e.currentTarget);
      void run(async()=>{
        const result=mode==='file'?await api(base+'/imports/preview',{method:'POST',body:form}):await save(base+'/imports/paste',{text:form.get('text')});
        setBatch(result.id);
      });
    }}>
      <Field label="Origem"><select value={mode} onChange={e=>setMode(e.target.value)}><option value="file">Planilha XLSX</option><option value="paste">Colar linhas do Excel</option></select></Field>
      {mode==='file'?<Field label="Planilha com a aba Clientes"><input type="file" name="file" accept=".xlsx" required/></Field>:
        <Field label="Linhas com cabeçalho CNPJ, Razão e AGENDADO" hint="Copie as três colunas com o cabeçalho diretamente do Excel."><textarea name="text" required maxLength={1048576}/></Field>}
      <Button busy={busy}>Gerar prévia</Button>
    </form><h3>Meus lotes</h3><Result q={q}>{d=><><Grid rows={d.items} cols={[
      ['Arquivo','filename'],['Recebido em',r=>stamp(r.created_at)],['Linhas','total'],['Aplicadas','applied'],
      ['Lote',r=><Button variant="ghost" onClick={()=>setBatch(r.id)}>{r.applied_at?'Ver resultado':'Revisar prévia'}</Button>]
    ]}/><Pager page={page} size={d.pageSize} total={d.total} set={setPage}/></>}</Result>
  </>}</Modal>;
}

function Directory() {
  const {user}=usePortal(),{run,busy}=useWrite();
  const [page,setPage]=useState(1),[search,setSearch]=useState(''),[status,setStatus]=useState('');
  const [modal,setModal]=useState<'create'|'edit'|'detail'|'import'|null>(null),[client,setClient]=useState<Row|null>(null);
  const filters={q:search,status};
  const q=useRead(resource+'?'+query({...filters,page}));
  const allowed=(action:string)=>['ADMIN','SUPERADMIN'].includes(user.role)&&can(user,'operational',action);
  const close=()=>setModal(null);
  return <div className="customer-workspace"><Head title="Clientes agendados">
    {allowed('create')&&<Button onClick={()=>setModal('create')}>Adicionar cliente</Button>}
    {allowed('import')&&<Button variant="secondary" onClick={()=>setModal('import')}>Importar clientes</Button>}
    {can(user,'operational','export')&&<Button variant="secondary" busy={busy} onClick={()=>void run(()=>download(base+'/export',filters,'clientes-agendados.xlsx'))}>Exportar cadastro</Button>}
  </Head><section className="panel"><div className="ssa-toolbar">
    <Field label="Buscar cliente"><input value={search} maxLength={150} placeholder="CNPJ, nome ou código" onChange={e=>{setSearch(e.target.value);setPage(1);}}/></Field>
    <Field label="Situação"><select value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="">Todas</option>{Object.entries(statuses).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field>
  </div><Result q={q}>{d=><><Grid rows={d.items} cols={[
    ['CNPJ','cnpj_display'],['Razão social',r=><button className="text-button" onClick={()=>{setClient(r);setModal('detail');}}>{r.legal_name}</button>],
    ['Unidade','unit'],['Situação',r=>statuses[r.status]],['Atualizado em',r=>stamp(r.updated_at)],
    ...(allowed('edit')?[['Ação',(r:Row)=><Button variant="ghost" onClick={()=>{setClient(r);setModal('edit');}}>Editar</Button>] as [string,(r:Row)=>ReactElement]]:[])
  ]}/><Pager page={page} size={d.pageSize} total={d.total} set={setPage}/></>}</Result></section>
  {(modal==='create'||modal==='edit')&&<ClientForm client={modal==='edit'?client:null} close={close}/>}
  {modal==='detail'&&client&&<ClientCard id={client.id} close={close}/>}
  {modal==='import'&&<ClientImports close={close}/>}</div>;
}

export function SchedulingClients() {
  const {user}=usePortal();
  return <Directory key={user.branchId+user.id}/>;
}
