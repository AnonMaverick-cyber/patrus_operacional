import {useEffect,useRef,useState} from 'react';
import {UploadCloud,FileSpreadsheet,Search,ArrowUpRight,CheckCircle2,Clock3,LoaderCircle,AlertCircle,History} from 'lucide-react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {usePortal} from '../App';
import {api,can,save} from '../api';
import {Button,Field} from '../ui';
import {Grid,Head,Result,display,stamp,useRead,useWrite,type Row} from './common';
import './imports.css';
import {Link} from 'react-router-dom';
const stages:Record<string,string>={PROCESSING:'Validando arquivo',PREVIEW:'Aguardando importação',PUBLISHED:'Base atualizada',FAILED:'Não importado',REVERTED:'Restaurado'};
const stage=(d:Row)=>{
 if(d.processing_state==='QUEUED')return 'Na fila';
 if(d.processing_state==='RECOVERING')return 'Aguardando retomada';
 if(d.stats?.stagingExpired)return 'Prévia expirada';
 if(d.status==='PREVIEW'&&d.stats?.publishError)return 'Publicação pendente';
 if(d.status==='PREVIEW'&&(d.stats?.invalid||d.stats?.conflicts||!d.stats?.valid))return 'Requer correção';
 if(d.status==='PREVIEW'&&d.auto_publish)return 'Atualizando base';
 return stages[d.status]||d.status;
};

function group(d:Row){
 if(d.status==='FAILED'||d.status==='PREVIEW'&&(d.stats?.invalid||d.stats?.conflicts||d.stats?.publishError||!d.stats?.valid))return 'attention';
 if(d.status==='PUBLISHED')return 'published';
 if(d.status==='REVERTED')return 'reverted';
 return 'pending';
}
function Status({batch}:{batch:Row}){
 const tone=group(batch);
 const Icon=tone==='attention'?AlertCircle:tone==='published'?CheckCircle2:tone==='reverted'?History:Clock3;
 return <span className={'import-state '+tone}><Icon size={14} aria-hidden="true"/>{batch.status==='PUBLISHED'&&batch.mode==='historical'?'Histórico atualizado':stage(batch)}</span>;
}
const stats:Record<string,string>={records:'Linhas de dados',trips:'Viagens identificadas',valid:'Documentos únicos válidos',volumes:'Volumes informados',unknownVolumes:'Documentos sem quantidade informada',invoiceRowsConsolidated:'Linhas de NF consolidadas',documentsWithInvoices:'Documentos com várias NFs',duplicates:'Linhas idênticas ignoradas',invalid:'Inválidos',noDeadline:'Sem prazo',outOfScope:'Outras filiais de entrega',totalRows:'Linhas de totais excluídas',repeatedHeaders:'Cabeçalhos repetidos',conflicts:'Conflitos',inserted:'Novos',changed:'Serão atualizados',unchanged:'Sem alteração',older:'Somente histórico (referência anterior)',periodStart:'Emissão inicial',periodEnd:'Emissão final'};
function processing(batch:Row){
 return batch.status==='PROCESSING'||(batch.status==='PREVIEW'&&batch.auto_publish&&group(batch)==='pending'&&!batch.stats?.stagingExpired);
}
export function ImportProgress({id,onInspect}:{id:string;onInspect:()=>void}){
 const {user}=usePortal(),client=useQueryClient();
 const query=useQuery<Row>({queryKey:['ssa',user.id,user.branchId,'imports/'+id],queryFn:({signal})=>api('/ssa/imports/'+id,{signal}),retry:false,
   refetchInterval:query=>!query.state.data||processing(query.state.data)?2000:false});
 const published=query.data?.status==='PUBLISHED';
 useEffect(()=>{
   if(published)void client.invalidateQueries({predicate:q=>q.queryKey[0]==='ssa'&&!String(q.queryKey[3]).startsWith('imports')});
 },[published,client,id]);
 const active=!query.isError&&(!query.data||processing(query.data));
 const Icon=active?LoaderCircle:published?CheckCircle2:AlertCircle;
 const label=query.isError?'Verificar importação':query.data?stage(query.data):'Processando planilha';
 return <button type="button" className="button secondary import-progress" onClick={onInspect} title={'Ver detalhes da importação'+(query.data?.filename?' · '+query.data.filename:'')}>
   <Icon aria-hidden="true" size={16} className={active?'import-progress-ring':undefined}/><span role="status">{label}</span></button>;
}
export function Imports({embedded=false,initialId='',onReceived}:{embedded?:boolean;initialId?:string;onReceived?:(id:string)=>void}={}){
 const {user}=usePortal(),{busy,run}=useWrite();const [id,select]=useState(initialId),[restore,setRestore]=useState(false);const [uploadNotice,setUploadNotice]=useState('');
 const list=useRead('imports',true,2000),detail=useRead('imports/'+id,!!id,1000);const [uploading,setUploading]=useState('');
 const qc=useQueryClient(),seen=useRef(new Set<string>()),initialized=useRef(false);
 useEffect(()=>{
   if(!list.data)return;
   const published=(list.data as Row[]).filter(d=>d.status==='PUBLISHED');
   const changed=initialized.current&&published.some(d=>!seen.current.has(d.id));
   published.forEach(d=>seen.current.add(d.id));initialized.current=true;
   if(changed)void qc.invalidateQueries({predicate:q=>q.queryKey[0]!=='ssa'||!String(q.queryKey[3]||'').startsWith('imports')});
 },[list.data,qc]);
 const allowed=can(user,'operational','import');
 const [query,setQuery]=useState(''),[filter,setFilter]=useState(''),[dragging,setDragging]=useState(false);
 const detailsRef=useRef<HTMLElement>(null);
 const latest=(list.data as Row[]|undefined)?.filter(row=>row.status==='PUBLISHED'&&row.mode!=='historical')
   .sort((a,b)=>Date.parse(b.reference_at)-Date.parse(a.reference_at)||Date.parse(b.published_at)-Date.parse(a.published_at))[0];
 function openBatch(batchId:string){
   select(batchId);setRestore(false);
   requestAnimationFrame(()=>detailsRef.current?.focus());
 }
 async function upload(file:File){
   setUploadNotice('');
   await run(async()=>{
     setUploading(file.name);
     try {
       const data=new FormData();
       data.append('file',file);
       if(file.lastModified>0)data.append('fileModified',new Date(file.lastModified).toISOString());
       const batch=await api('/ssa/imports/upload',{method:'POST',body:data});
       if(onReceived){onReceived(batch.id);return;}
       openBatch(batch.id);
       if(batch.duplicate)setUploadNotice('Este conteúdo já está registrado. Consulte o estado do lote abaixo.');
       await list.refetch();
     } finally {setUploading('');}
   },'Arquivo recebido para validação.');
 }
 return <div className="ssa-imports">{!embedded&&<Head title="Importações" sub="Atualize a base de entregas e acompanhe o resultado de cada arquivo."/>}{can(user,'operational','import')&&<Link to="/operacional/nao-embarcados">Gerenciar Não Embarcados</Link>}
 <div className={embedded ? "import-dialog-entry" : "import-overview"}>
 {allowed&&<section className="panel import-entry"><h2>Importar Resumo de Entregas</h2><p className="import-meta">Escolha a exportação do Resumo de Entregas do Benner para atualizar os documentos, viagens e prazos do painel operacional.</p>
 <label className={'import-drop'+(dragging?' dragging':'')} onDragOver={e=>{e.preventDefault();setDragging(true);}} onDragLeave={()=>setDragging(false)} onDrop={e=>{
   e.preventDefault();setDragging(false);if(busy||uploading)return;
   if(e.dataTransfer.files.length!==1){setUploadNotice('Envie uma planilha por vez.');return;}void upload(e.dataTransfer.files[0]);
 }}>
 <input type="file" aria-label="Selecione a planilha" accept=".xlsx,.xls,.xlsm,.csv" disabled={busy||!!uploading} onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void upload(file);}}/>
 <span className="import-upload-icon"><UploadCloud size={26}/></span><strong>{uploading?'Enviando '+uploading:'Arraste ou selecione o Resumo de Entregas'}</strong><span>XLSX, XLS, XLSM ou CSV</span>
 </label><p className="import-hint" role="status">{uploadNotice||'A publicação é automática após a validação.'}</p></section>}
 {!embedded&&<section className="panel import-current"><h2><CheckCircle2 size={18}/>Última base publicada</h2><Result q={list}>{()=>latest?<><div className="import-current-title"><strong>{latest.filename}</strong><button type="button" className="text-button" onClick={()=>openBatch(latest.id)}>Ver lote <ArrowUpRight size={14}/></button></div><p className="import-meta">Referência {stamp(latest.reference_at)} · {latest.username||latest.responsible}</p>
 <dl className="import-metrics">{[['Documentos',latest.stats?.valid],['Novos',latest.stats?.inserted],['Atualizados',latest.stats?.changed]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{display(value)}</dd></div>)}</dl></>:<p className="import-meta">Nenhuma base operacional publicada no histórico recente.</p>}</Result></section>}</div>
 {!!id&&<section key={id} ref={detailsRef} tabIndex={-1} aria-label="Detalhes do lote selecionado" className="panel ssa-block import-detail"><Result q={detail}>{(d:Row)=><><div className="import-detail-heading"><h2>{d.filename}</h2><Status batch={d}/></div><p className="import-meta">Referência {stamp(d.reference_at)} · Enviado por {d.username||d.responsible}</p><details className="import-audit"><summary>Dados de auditoria</summary><dl className="ssa-facts">{Object.entries({'Responsável':d.responsible,'Usuário':d.username,'Origem do horário':({file:'Modificação do arquivo',workbook:'Modificação interna da planilha',declared:'Referência informada'} as Record<string,string>)[d.reference_source],'Fonte':d.source,'Processamento (s)':d.updated_at&&d.created_at?Math.round((+new Date(d.updated_at)-+new Date(d.created_at))/1000):null,'Tamanho (bytes)':d.file_bytes,'SHA-256':d.file_hash,'Cobertura por emissão':d.coverage_from?d.coverage_from+' a '+d.coverage_to:null}).filter(([,v])=>v!=null).map(([label,value])=><div key={label}><dt>{label}</dt><dd style={{overflowWrap:'anywhere'}}>{display(value)}</dd></div>)}</dl></details>{d.stats?.stagingExpired&&<p>Prévia expirada. Envie a fonte novamente para reprocessar.</p>}
 {(d.status==='PROCESSING'||(d.status==='PREVIEW'&&d.auto_publish&&!d.stats?.invalid&&!d.stats?.conflicts&&d.stats?.valid>0))&&<><progress aria-label="Processamento em andamento"/><p>Pode continuar usando o sistema. A importação continua em segundo plano.</p></>}
 {d.status==='PUBLISHED'&&<p className="notice">{d.mode==='historical'?'Histórico atualizado':'Base atualizada'}: {display(d.stats.inserted)} novos, {display(d.stats.changed)} atualizados e {display(d.stats.unchanged)} sem alteração.</p>}
 {d.stats?.publishError&&d.status!=='PUBLISHED'&&<p role="alert">{d.stats.publishError}</p>}
 {d.status==='PREVIEW'&&!d.stats?.valid&&!d.errors?.length&&<p role="alert">Nenhum documento válido encontrado. Confira a planilha e envie novamente.</p>}
 {!!d.errors?.length&&<section className="import-issues"><div className="import-detail-heading"><h3><AlertCircle size={18}/>O que corrigir na planilha</h3><a href={'/api/ssa/imports/'+id+'/errors.csv'} download>Baixar relatório completo em CSV</a></div>
 <p role="alert">A publicação foi bloqueada. Confira {d.errors.length===1?'o motivo abaixo':'os motivos abaixo'} e envie a planilha corrigida.</p>
 <Grid rows={d.errors} cols={[[ 'Linha',r=>r.row_no>0?display(r.row_no):'Arquivo'],['Motivo','reason']]}/></section>}
 <details><summary>Detalhes da validação e pré-visualização</summary><dl className="ssa-facts">{Object.entries(stats).filter(([k])=>d.stats?.[k]!=null).map(([k,v])=><div key={k}><dt>{k==='changed'&&d.status==='PUBLISHED'?'Atualizados':v}</dt><dd>{display(d.stats[k])}</dd></div>)}</dl>
 {d.stats?.layout&&<details open><summary>Estrutura reconhecida: {d.stats.layout.columns} colunas · {d.stats.layout.recognized} campos originais</summary><p>{d.stats.layout.invoiceDetail?'Exportação detalhada por nota fiscal. NFs distintas do mesmo documento são consolidadas apenas quando os demais campos concordam.':'Exportação de documentos.'}</p>{!!d.stats.layout.missing?.length&&<p>Campos ausentes preservados dos registros anteriores: {d.stats.layout.missing.map((f:Row)=>f.label).join(' · ')}.</p>}{!!d.stats.layout.extra?.length&&<p>Campos adicionais preservados: {d.stats.layout.extra.map((f:Row)=>f.label).join(' · ')}.</p>}</details>}
 {d.stats?.unknownVolumes>0&&<p className="notice amber">{display(d.stats.unknownVolumes)} documentos não informam volumes. O total soma somente quantidades conhecidas.</p>}
 {d.status==='FAILED'&&<p role="alert">Corrija a inconsistência indicada e envie o arquivo novamente. Reenvios de lotes que falharam são reprocessados.</p>}
 {d.status==='PREVIEW'&&d.mode==='incremental'&&<p>A confirmação inclui os novos documentos e atualiza somente os correspondentes. Nenhum documento ausente será excluído.</p>}
 {['branches','statuses'].map((k)=><details key={k}><summary>{k==='branches'?'Filiais encontradas':'Status encontrados'}</summary><p>{Object.entries(d.stats?.[k]||{}).map(([key,count])=>key+' ('+count+')').join(' · ')||'—'}</p></details>)}
 {!!d.preview?.length&&<><h3>Pré-visualização</h3><Grid rows={d.preview} cols={[[ 'Linha','row_no'],['Documento','number'],['Tipo','type'],['Volumes','volumes'],['Filial atual','branch'],['Status','status']]}/></>}
 </details>
 {allowed&&d.status==='PREVIEW'&&!d.auto_publish&&<Button busy={busy} disabled={!!(d.stats.invalid||d.stats.conflicts)||!d.stats.valid} onClick={()=>run(()=>save('/ssa/imports/'+id+'/publish',{}),'Base atualizada.')}>Importar e atualizar base</Button>}
 {!embedded&&can(user,'operational','reverse')&&d.status==='PUBLISHED'&&(!restore?<Button variant="secondary" onClick={()=>setRestore(true)}>Recuperar versão anterior</Button>:<form className="ssa-form" onSubmit={e=>{e.preventDefault();const reason=new FormData(e.currentTarget).get('reason');void run(async()=>{await save('/ssa/imports/'+id+'/restore',{reason});setRestore(false);},'Versão anterior recuperada.');}}><Field label="Justificativa da restauração"><input name="reason" minLength={5} required/></Field><Button busy={busy}>Confirmar restauração</Button></form>)}</>}</Result></section>}
 {!embedded&&<section className="panel import-history"><div className="import-history-heading"><h2>Histórico de importações</h2><div className="import-filters"><label><Search size={16}/><input aria-label="Buscar arquivo ou usuário" placeholder="Buscar arquivo ou usuário" value={query} onChange={e=>setQuery(e.target.value)}/></label><select aria-label="Filtrar por estado" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">Todos os estados</option><option value="published">Publicados</option><option value="attention">Requer atenção</option><option value="pending">Em andamento ou em prévia</option><option value="reverted">Restaurados</option></select></div></div>
 <Result q={list}>{(data:Row[])=><Grid rows={data.filter(r=>(!filter||group(r)===filter)&&[r.filename,r.username,r.responsible].some(v=>String(v??'').toLocaleLowerCase('pt-BR').includes(query.trim().toLocaleLowerCase('pt-BR'))))} empty={data.length?'Nenhum lote corresponde à busca.':'Nenhuma planilha recebida.'} cols={[
 ['Arquivo',r=><button className="import-filename" type="button" aria-pressed={id===r.id} onClick={()=>openBatch(r.id)}><FileSpreadsheet size={17} aria-hidden="true"/>{r.filename}</button>],
 ['Estado',r=><Status batch={r}/>],['Documentos',r=>display(r.stats?.valid)],['Recebimento',r=>stamp(r.created_at)],['Usuário','username']
 ]}/>}</Result></section>}</div>;
}

