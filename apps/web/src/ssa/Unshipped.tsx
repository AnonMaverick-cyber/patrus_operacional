import {useState} from 'react';
import {Link} from 'react-router-dom';
import {api,can} from '../api';
import {usePortal} from '../App';
import {Button,Field} from '../ui';
import {Grid,Pager,Result,root,useRead,useWrite,type Row} from './common';

const rules:Record<string,string>={AUD001:'Embarque registrado com transferência pendente',AUD002:'Sem ocorrência informada',AUD003:'Zero volumes',AUD004:'Sem previsão',AUD005:'Atraso informado',AUD006:'Rota a definir',AUD007:'Sem rota',AUD008:'Sem filial de destino',AUD009:'Data de baixa não informada',AUD010:'Sem data da última transferência',AUD011:'Transferência anterior à emissão'};

export function UnshippedUpload(){
  const [preview,setPreview]=useState<Row|null>(null);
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
      <details><summary>Conferir as {preview.schema.length} colunas</summary><Grid rows={preview.schema} cols={ [['Coluna','original'],['Campo',r=>r.field||'Adicional'],['Preenchidos','filled'],['Vazios','empty'],['Distintos','distinct']] }/></details>
      <Field label="Cobertura da consulta (filial, período e filtros do Benner)"><input value={coverage} maxLength={180} onChange={e=>setCoverage(e.target.value)}/></Field>{preview.errors.length?<ul>{preview.errors.map((e:string,i:number)=><li key={i}>{e}</li>)}</ul>:<Button busy={busy} disabled={coverage.trim().length<3} onClick={()=>void run(async()=>{
        await api('/ssa/imports/unshipped/'+preview.id+'/publish',{method:'POST',body:JSON.stringify({coverage})});setPreview(null);
      },'Consulta de Não Embarcados publicada.')}>Publicar esta consulta</Button>}
    </>}
    <Link to={root+'transferencias#nao-embarcados'}>Consultar Não Embarcados</Link>
  </details>;
}
export function UnshippedPanel(){
  const {user}=usePortal();
  const [search,setSearch]=useState(''),[rule,setRule]=useState(''),[page,setPage]=useState(1);
  const query=useRead('imports/unshipped/current?'+new URLSearchParams({q:search,rule,page:String(page)}));
  return <section className="panel ssa-block" id="nao-embarcados"><h2>Não Embarcados</h2>
    <Result q={query}>{d=>!d?.id?<p>Nenhuma consulta publicada. {can(user,'operational','import')&&<Link to={root+'importacoes'}>Importar planilha</Link>}</p>:<>
      <div className="ssa-toolbar"><Field label="Documento, série, filial atual, rota ou status"><input type="search" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/></Field>
      <Field label="Critério de conferência"><select value={rule} onChange={e=>{setRule(e.target.value);setPage(1);}}><option value="">Todos</option>{Object.entries(rules).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field></div>
      <p>Cobertura: {d.coverage} · {d.comparison?.new||0} novos · {d.comparison?.changed||0} alterados · {d.comparison?.absent||0} ausentes na consulta</p><p>{d.total} documentos · {d.volumes??'—'} volumes</p>
      <Grid rows={d.items.map((r:Row)=>({...r.data,id:r.document_key,rules:r.rules}))} cols={ [['Documento','document_number'],['Série','document_series'],['Tipo','document_type'],['Filial atual','current_branch'],['Destino','destination_branch'],['Status','document_status'],['Volumes','volume_count'],['Última ocorrência','latest_occurrence'],['Conferência',r=><details><summary>{r.rules.length} critérios</summary>{r.rules.map((k:string)=><p key={k}>{rules[k]}</p>)}</details>]] }/>
      <Pager total={d.total} size={30} page={page} set={setPage}/>
    </>}</Result></section>;
}
