import {ChartPanel} from './ChartPanel';
import {UnshippedOrderNote} from './UnshippedAge';
import {unshippedReportColumns,UnshippedReportTotals,unshippedValue} from './UnshippedReport';
import {UnshippedDirectory,type DocumentGroup} from './UnshippedDirectory';
import {OperationalAttachments} from './OperationalAttachments';
import {caseTabs,UnshippedCases} from './UnshippedCases';
import {useEffect,useRef,useState} from 'react';
import {useIsFetching,useQueryClient} from '@tanstack/react-query';
import './unshipped.css';
import './unshipped-workspace.css';
import {Link,useSearchParams} from 'react-router-dom';
import {positivePage} from './route-values';
import {Paperclip,PackageOpen,SlidersHorizontal,AlertTriangle,CalendarClock,ChevronDown,Clock3,FileSpreadsheet,FileText,RefreshCw,Truck} from 'lucide-react';
import {api,can,number} from '../api';
import {usePortal} from '../App';
import {Button,Field,Modal} from '../ui';
import {display,Grid,Pager,Result,root,stamp,useRead,useWrite,type Row} from './common';

const rules:Record<string,string>={AUD002:'Sem ocorrência informada',AUD003:'Zero volumes',AUD004:'Sem previsão',AUD005:'Atraso informado',AUD006:'Rota a definir',AUD007:'Sem rota',AUD008:'Sem filial de destino',AUD009:'Data de baixa não informada',AUD010:'Sem data da última transferência',AUD011:'Transferência anterior à emissão',AUD012:'Movimentação acima do limite configurado'};

function bennerStamp(value?:string|null){
  return value?stamp(value+'-03:00'):'não informada';
}

function PriorityCards({data,rule,select}:{data:Row;rule:string;select:(value:string)=>void}){
  const cards=[
    {code:'',label:'Documentos',value:data.priorities.documents,note:(data.priorities.volumes==null?'—':number(Number(data.priorities.volumes)))+' volumes',Icon:FileText,tone:'neutral'},
    {code:'AUD005',label:'Atraso informado',value:data.priorities.delayed,note:'Dias de atraso maiores que zero no Benner',Icon:AlertTriangle,tone:'danger'},
    {code:'AUD008',label:'Sem destino',value:data.priorities.no_destination,note:'Filial de destino não informada',Icon:Truck,tone:'warning'},
    {code:'AUD004',label:'Sem previsão',value:data.priorities.no_deadline,note:'Previsão de entrega não informada',Icon:CalendarClock,tone:'info'},
    {code:'AUD012',label:'Movimentação antiga',value:data.priorities.stale,note:'Acima de '+data.staleHours+'h na importação',Icon:Clock3,tone:'warning'},
  ];
  return <div className="unshipped-priorities" role="group" aria-label="Filtrar pendências de Não Embarcados">
    {cards.map(({code,label,value,note,Icon,tone})=><button key={code} type="button" className={'unshipped-priority '+tone} aria-pressed={rule===code} onClick={()=>select(rule===code?'':code)}>
      <span className="unshipped-priority-label"><Icon size={18} aria-hidden="true"/>{label}</span>
      <strong>{number(value)}</strong><small>{note}</small>
    </button>)}
  </div>;
}

function DocumentRows({items,sensitive,open}:{items:Row[];sensitive:boolean;open:(line:number)=>void}){
  const reportColumns=unshippedReportColumns(sensitive,row=>open(row.line));
  const labels=[...reportColumns.map(([label])=>label),'Status','Tratativa do documento','Localização informada','Prazo e movimentação','Última ocorrência','Conferência','Busca física','Viagem atual','Última transferência','Prioridade'];
  const [hidden,setHidden]=useState<string[]>(()=>{
    const defaults=['Prazo e movimentação','Última ocorrência','Conferência','Busca física','Viagem atual','Última transferência','Prioridade'];
    try{
      const saved=localStorage.getItem('unshipped-document-columns-v3');
      if(saved)return JSON.parse(saved);
      const previous=localStorage.getItem('unshipped-document-columns-v2');
      return previous?(JSON.parse(previous) as string[]).filter(label=>labels.includes(label)&&label!=='Status'):defaults;
    }catch{return defaults}
  });
  const visibleReportColumns=reportColumns.filter(([label])=>!hidden.includes(label));
  if(!items.length)return <p className="unshipped-empty" role="status">Nenhum documento encontrado com os filtros selecionados.</p>;
  return <><UnshippedOrderNote/><details className="case-columns"><summary>Colunas da tabela</summary>{labels.filter(label=>label!=='Nº CT-e / RPS').map(label=><label key={label}><input type="checkbox" checked={!hidden.includes(label)} onChange={e=>{const next=e.target.checked?hidden.filter(k=>k!==label):[...hidden,label];setHidden(next);try{localStorage.setItem('unshipped-document-columns-v3',JSON.stringify(next))}catch{}}}/>{label}</label>)}</details><div className="unshipped-documents table-scroll" role="region" aria-label="Documentos de Não Embarcados" tabIndex={0}>
    <table role="table"><thead><tr role="row">{labels.filter(l=>!hidden.includes(l)).map(label=><th key={label} className={visibleReportColumns.find(([name])=>name===label)?.[2]} scope="col" role="columnheader">{label}</th>)}</tr></thead>
      <tbody>{items.map(row=>{
        const d=row.data;
        const reportRow:Row={
          line:row.line, type:d.document_type, number:d.document_number, series:d.document_series,
          invoice_numbers:d.invoice_numbers, sender_name:d.sender_name, recipient_name:d.recipient_name,
          destination:d.destination_branch, emission_days:row.emission_days, volumes:d.volume_count,
          cargo_value:d.total_value,
        };
        const findings=row.rules.filter((code:string)=>code!=='AUD009');
        return <tr key={row.document_key} role="row">
          {visibleReportColumns.map(([label,cell,className])=>
            <td key={label} className={className} data-label={label} role="cell">
              {typeof cell==='string'?display(reportRow[cell]):cell(reportRow)}
            </td>
          )}
          <td data-label="Status" hidden={hidden.includes('Status')} role="cell"><span className="unshipped-status">{display(d.document_status)}</span></td>
          <td data-label="Tratativa do documento" hidden={hidden.includes('Tratativa do documento')} role="cell"><span className="unshipped-treatment-state" data-state={row.treatment?.state}>{row.treatment?.state??'Sem tratativa'}</span>{row.treatment&&<><small>Registrado por {row.treatment.assignee}</small>{row.treatment.context?.delegateName&&<small>Encaminhado para {row.treatment.context.delegateName}</small>}<small>{row.treatment.note}</small></>}</td>
          <td data-label="Localização informada" hidden={hidden.includes('Localização informada')} role="cell"><strong>{display(d.current_branch)} → {display(d.destination_branch)}</strong>{row.local_case&&<strong className="unshipped-local">Destino SSA · conferir</strong>}{!d.destination_branch&&<small>Destino não informado</small>}<small>Origem {display(d.origin_branch)} · {display(d.operational_route)}</small></td>
          <td data-label="Prazo e movimentação" hidden={hidden.includes('Prazo e movimentação')} role="cell"><span>Previsão {bennerStamp(d.expected_delivery_at)}</span><small className={Number(d.source_delay_days)>0?'unshipped-delay':undefined}>Atraso Benner {d.source_delay_days==null?'não informado':d.source_delay_days+' dias'}</small><small>Movimentação {bennerStamp(d.last_movement_at)}</small><small>{row.movement_days==null?'Movimentação não informada':row.movement_days<0?'Movimentação futura · conferir':row.movement_days+' dias desde a movimentação'}</small></td>
          <td data-label="Última ocorrência" hidden={hidden.includes('Última ocorrência')} role="cell">{display(d.latest_occurrence)}</td>
          <td data-label="Conferência" hidden={hidden.includes('Conferência')} role="cell">{findings.length?<details><summary>{findings.length} {findings.length===1?'critério':'critérios'}</summary><ul>{findings.map((code:string)=><li key={code}>{rules[code]||code}</li>)}</ul></details>:<span>Sem critérios operacionais acionados</span>}</td>
          {[['Busca física',[row.physical_state,row.location].filter(Boolean).join(' · ')||'Sem conferência'],['Viagem atual',row.trip],['Última transferência',bennerStamp(d.last_transfer_at)],['Prioridade',row.treatment?.context?.priority]].filter(([label])=>!hidden.includes(label)).map(([label,value])=><td key={label} data-label={label} role="cell">{display(value)}</td>)}
        </tr>;
      })}</tbody>
    </table>
  </div></>;
}

function ImportHistory(){
  const [page,setPage]=useState(1),[id,setId]=useState('');
  const list=useRead('imports/unshipped/runs?page='+page),report=useRead('imports/unshipped/runs/'+id,!!id);
  return <><Result q={list}>{d=><><Grid rows={d.runs} cols={ [['Arquivo',r=><button type="button" className="text-button" onClick={()=>setId(r.id)}>{r.filename}</button>],['Documentos','documents'],['Erros','errors'],['Enviado por','importer'],['Recebido em',r=>stamp(r.received_at)],['Publicado por','publisher'],['Situação',r=>r.published_at?'Publicado':r.errors?'Requer correção':'Prévia']] }/>
    <Button variant="ghost" disabled={page===1} onClick={()=>setPage(page-1)}>Anterior</Button><Button variant="ghost" disabled={d.runs.length<20} onClick={()=>setPage(page+1)}>Próxima</Button></>}</Result>
    {id&&<Modal wide title="Relatório de importação" onClose={()=>setId('')}><Result q={report}>{d=><section className="ne-import-report"><p><strong>{d.filename}</strong> · {d.report.documents} documentos · {d.report.footers} rodapés</p><details><summary>Identificador do arquivo (SHA-256)</summary><code>{d.hash}</code></details>
    <p className="ne-import-result" data-errors={Boolean(d.report.errors.length)}>{d.report.errors.length?d.report.errors.join(' · '):'Totais reconciliados'}</p><Grid rows={d.report.schema} cols={ [['Coluna','original'],['Campo','field'],['Preenchidos','filled'],['Vazios','empty'],['Distintos','distinct']] }/>
    {Object.entries(d.report.newValues||{}).map(([field,values])=>Array.isArray(values)&&values.length>0&&<p key={field}>Novos valores em {d.report.schema.find((c:Row)=>c.field===field)?.original}: {values.join(', ')}</p>)}</section>}</Result></Modal>}
  </>;
}
function ColumnMapping(){
  const q=useRead('imports/unshipped/mapping'),{busy,run}=useWrite();
  return <details><summary>Mapeamento de colunas e limite de movimentação</summary><Result q={q}>{d=><><form className="ssa-form" onSubmit={e=>{
    e.preventDefault();const form=e.currentTarget;const body=JSON.stringify(Object.fromEntries(new FormData(form)));
    void run(async()=>{await api('/ssa/imports/unshipped/mapping',{method:'POST',body});form.reset();},'Mapeamento salvo. Selecione novamente o arquivo para validar.');
  }}><p>Se o Benner renomear uma coluna, digite o título recebido e escolha o campo equivalente no portal. Depois de salvar, envie o arquivo novamente.</p><Field label="Cabeçalho recebido"><input name="source" required maxLength={160} list="unshipped-aliases"/></Field>
  <datalist id="unshipped-aliases">{Object.keys(d.aliases).map(k=><option key={k} value={k}/>)}</datalist>
  <Field label="Campo correspondente"><select name="target">{d.headers.map((k:string)=><option key={k}>{k}</option>)}<option value="">Remover mapeamento</option></select></Field>
  <Button busy={busy}>Salvar mapeamento</Button>{Object.entries(d.aliases).map(([k,v])=><p key={k}>{k} → {String(v)}</p>)}</form>
  <form className="ssa-form" onSubmit={e=>{e.preventDefault();const hours=Number(new FormData(e.currentTarget).get('hours'));void run(()=>api('/ssa/imports/unshipped/settings/staleness',{method:'POST',body:JSON.stringify({hours})}),'Limite salvo para as próximas importações.');}}>
    <p>Este limite define quantas horas sem movimentação acionam o indicador Movimentação antiga nas próximas importações.</p><Field label="Conferir movimentações acima de (horas)"><input name="hours" type="number" min={1} max={8760} required defaultValue={d.staleHours}/></Field><Button busy={busy}>Salvar limite</Button></form></>}</Result></details>;
}
function CasePolicy(){
  const q=useRead('imports/unshipped/policy'),{busy,run}=useWrite();
  return <details><summary>Motivos, locais e prioridade da fila</summary><Result q={q}>{d=><form className="ssa-form" onSubmit={e=>{
    e.preventDefault();const v=Object.fromEntries(new FormData(e.currentTarget));const lines=(key:string)=>String(v[key]).split(/\r?\n/).map(t=>t.trim()).filter(Boolean);
    void run(()=>api('/ssa/imports/unshipped/policy',{method:'POST',body:JSON.stringify({reasons:lines('reasons'),locations:lines('locations'),ageDays:Number(v.ageDays),deadlineHours:Number(v.deadlineHours),movementHours:Number(v.movementHours),valueThreshold:v.valueThreshold?Number(v.valueThreshold):null})}),'Configuração salva.');
  }}><Field label="Motivos de investigação (um por linha)"><textarea name="reasons" rows={5} required defaultValue={d.reasons.join('\n')}/></Field>
  <Field label="Locais de busca (um por linha)"><textarea name="locations" rows={5} required defaultValue={d.locations.join('\n')}/></Field>
  {Object.entries({ageDays:'Permanência na lista (dias)',movementHours:'Tempo sem movimentação (horas)',deadlineHours:'Proximidade do prazo (horas)',valueThreshold:'Valor para investigação prioritária (opcional)'}).map(([k,label])=><Field key={k} label={label}><input type="number" min={k==='valueThreshold'?0.01:1} step={k==='valueThreshold'?0.01:1} name={k} required={k!=='valueThreshold'} defaultValue={d[k]??''}/></Field>)}
  <Button busy={busy}>Salvar critérios da fila</Button></form>}</Result></details>;
}
export function UnshippedUpload({onPublished}:{onPublished:()=>void}){
  const {user}=usePortal();
  const showCargoValue=['ADMIN','SUPERADMIN','SUPERVISOR'].includes(user.role);
  const [preview,setPreview]=useState<Row|null>(null);
  const [history,setHistory]=useState(false);
  const [filename,setFilename]=useState('');
  const [published,setPublished]=useState(false);
  const {busy,run,runImport}=useWrite();
  const publish=()=>void runImport(async()=>{
    await api('/ssa/imports/unshipped/'+preview?.id+'/publish',{method:'POST'});
    setPublished(true);setPreview(null);setFilename('');
    onPublished();
  });
  return <details className="panel ssa-block unshipped-upload">
    <summary className="unshipped-launch">
      <span className="unshipped-launch-icon"><FileSpreadsheet size={23} aria-hidden="true"/></span>
      <span className="unshipped-launch-copy"><strong>Importar Não Embarcados</strong><small>{filename||'Planilha do Benner · XLSX · Aba Consulta'}</small></span>
      <span className="unshipped-launch-arrow"><ChevronDown size={18} aria-hidden="true"/></span>
    </summary>
    <div className="unshipped-upload-body"><label className="unshipped-picker"><FileText size={26} aria-hidden="true"/>
    <span><strong>{filename||'Exportação do Benner'}</strong><small>Arquivo .xlsx · Aba Consulta · Mantenha os cabeçalhos e o rodapé.</small></span>
    <b>{filename?'Trocar arquivo':'Escolher arquivo'}</b><input aria-label="Arquivo Benner de Não Embarcados (.xlsx)" type="file" accept=".xlsx" disabled={busy} onChange={e=>{
      const file=e.target.files?.[0];if(!file)return;e.target.value='';setPreview(null);setFilename(file.name);setPublished(false);
      if(file)void run(async()=>{const body=new FormData();body.append('file',file);
        setPreview(await api('/ssa/imports/unshipped/preview',{method:'POST',body}));});
    }}/></label>
    {busy&&<p role="status">Processando…</p>}
    {preview&&<><section className="unshipped-review"><h3>Conferência do arquivo</h3><p>Compare estes totais com o rodapé da planilha.</p><dl>
      <div><dt>Documentos</dt><dd>{preview.documents}</dd></div>
      <div><dt>Volumes</dt><dd>{preview.totals.volume_count??'—'}</dd></div>
      {showCargoValue&&<div><dt>Valor da mercadoria</dt><dd>{unshippedValue(preview.totals.total_value)}</dd></div>}
      <div><dt>Linhas de rodapé</dt><dd>{preview.footers}</dd></div>
    </dl>
      {!!preview.missing?.length&&<p>Campos ausentes: {preview.missing.join(', ')}</p>}{!!preview.schemaChanges?.length&&<details open><summary>Mudanças desde a consulta publicada</summary><ul>{preview.schemaChanges.map((v:string)=><li key={v}>{v}</li>)}</ul></details>}<details><summary>Conferir as {preview.schema.length} colunas</summary><Grid rows={preview.schema} cols={ [['Coluna','original'],['Campo',r=>r.field||'Adicional'],['Preenchidos','filled'],['Vazios','empty'],['Distintos','distinct']] }/></details>
      </section><section className="unshipped-publish"><h3>Publicação no painel</h3><p>Ao publicar, esta planilha substitui a consulta atual.</p>
      {preview.errors.length ? <>
        <strong>Corrija os itens abaixo e envie o arquivo novamente.</strong>
        <ul>{preview.errors.map((e:string,i:number)=><li key={i}>{e}</li>)}</ul>
      </> : <Button busy={busy} onClick={publish}>Publicar e substituir</Button>}
    </section></>}
    {published&&<p className="unshipped-receipt" role="status"><strong>Planilha publicada</strong><span>A consulta anterior foi substituída.</span></p>}
    <footer className="unshipped-tools"><details onToggle={e=>setHistory(e.currentTarget.open)}><summary>Histórico de importações de Não Embarcados</summary><p>Selecione um arquivo para consultar o resultado da validação.</p>{history&&<ImportHistory/>}</details>{['ADMIN','SUPERADMIN'].includes(user.role)&&<><ColumnMapping/><CasePolicy/></>}</footer></div>
  </details>;
}
function DocumentInspection({path,close}:{path:string;close:()=>void}){
  const [state,setState]=useState('Pendente de análise');
  const q=useRead(path),{user}=usePortal(),{busy,run}=useWrite();
  const team=useRead('imports/unshipped/team',can(user,'operational','edit')),policy=useRead('imports/unshipped/policy');
  return <Modal wide title={q.data?'Tratativas · Documento '+q.data.fields.Número:'Tratativas do documento'} onClose={close}><Result q={q}>{d=><>
    <div className="case-sheet">
<details className="case-reference"><summary><FileText size={18} aria-hidden="true"/>Dados do documento e observações do portal</summary>    <dl className="ops-trip-details">{Object.entries(d.fields as Record<string,string|null>).map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v??'—'}</dd></div>)}</dl>
    <h3>Prazo e movimentação</h3><p>{d.indicators.deadline_classification} · Última movimentação: {d.indicators.data_freshness}</p><p>Atraso informado: {d.indicators.source_delay_days??'—'} · Dias completos de atraso pelo relógio do portal: {d.indicators.delay_calculated_by_portal??'—'}</p><h3>Resumo de Entregas</h3><p>{d.reconciliation}</p>{d.related?<p><Link to={root+'documentos/'+d.related.id}>Consultar documento relacionado</Link> · {d.related.trip||'Viagem não informada'} · {[d.related.trailer,d.related.second_trailer].filter(Boolean).join(' / ')||'Carreta não informada'}</p>:null}{d.related&&<><p>Resumo atualizado em {stamp(d.related.reference_at)} · Consulta publicada em {stamp(d.publication)}</p><dl className="ops-trip-details">{Object.entries({current_branch:'Filial atual no Resumo',delivery_branch:'Filial de entrega',status:'Status no Resumo',volumes:'Volumes no Resumo',original_deadline:'Previsão original',updated_deadline:'Previsão atualizada',trip_number:'Número da viagem',trip:'Viagem atual',plate:'Placa',driver:'Motorista',started_at:'Início da viagem',arrived_at:'Chegada do veículo',route:'Linha de viagem',occurrence:'Ocorrência operacional',occurrence_at:'Data da ocorrência',occurrence_owner:'Responsável pela ocorrência',responsibility:'Classificação de responsabilidade',created_by:'Usuário incluiu',modified_by:'Usuário alterou'}).filter(([k])=>Object.hasOwn(d.related,k)).map(([k,label])=><div key={k}><dt>{label}</dt><dd>{display(d.related[k])}</dd></div>)}</dl></>}{!!d.signals?.length&&<><h3>Informações para investigar</h3><ul>{d.signals.map((v:string)=><li key={v}>{v}</li>)}</ul></>}{d.complementStatus&&<p>{d.complementStatus} · O Resumo é anterior à última movimentação informada pelo Benner.</p>}
    {!!d.differences?.length&&<><h3>Diferenças para validação</h3><Grid rows={d.differences} cols={ [['Campo','label'],['Não Embarcados','left'],['Resumo de Entregas','right']] }/></>}
    {!!d.sourceFields?.length&&<details><summary>Todos os campos disponíveis do Resumo</summary><Grid rows={d.sourceFields} cols={ [['Coluna','column'],['Campo','label'],['Valor','value']] }/></details>}<h3>Observações do portal</h3>{d.observations.map((o:Row)=><div key={o.published_at}><p>{new Date(o.published_at).toLocaleString('pt-BR',{timeZone:'America/Bahia'})} · {({new:'Identificado na consulta',changed:'Alteração observada',absent:'Ausente na consulta'} as Record<string,string>)[o.kind]}</p>{o.changes.length>0&&<Grid rows={o.changes} cols={ [['Campo','field'],['Antes','before'],['Depois','after']] }/>}</div>)}
    <h3>Conferência operacional</h3><ul className="unshipped-findings">{d.rules.filter((code:string)=>code!=='AUD009').map((code:string)=><li key={code}>{rules[code]||code}</li>)}</ul>
</details>
    {d.auditMatches?.length ? <section className="case-audit-matches"><h3>Correspondências na auditoria</h3><p>Dados cruzados pelo número do documento. A referência mostra quando a auditoria foi recebida.</p><Grid rows={d.auditMatches} cols={ [['Processo','processNumber'],['Documento','documentNumber'],['Status do processo','processStatus'],['Status do documento','documentStatus'],['Última leitura',r=>stamp(r.lastScanAt)],['Filial de entrega','deliveryBranch'],['Cidade','city'],['Rota','route'],['Volumes','volumes'],['Referência',r=>stamp(r.referenceAt)] ] }/></section> : <p className="case-audit-empty">Nenhum registro correspondente encontrado na auditoria importada para este documento.</p>}
    {can(user,'operational','edit')&&<form className="case-editor" onChange={e=>{e.currentTarget.dataset.unsaved='true';}} onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const values=Object.fromEntries(new FormData(form));const {rule,state,note,...extra}=values;const body=JSON.stringify({rule,state,note,context:{...extra,located:extra.located===''?null:Number(extra.located)}});void run(async()=>{await api('/ssa/'+path+'/actions',{method:'POST',body});form.reset();delete form.dataset.unsaved;setState('Pendente de análise');},'Tratativa registrada.');}}>
    <h3 className="case-editor-title">Registrar acompanhamento</h3><Field label="Situação"><select name="state" value={state} onChange={e=>setState(e.target.value)}>{["Pendente de análise","Em investigação","Em busca física","Localizada","Localizada parcialmente","Não localizada","Aguardando retorno de filial","Aguardando transferência","Aguardando definição de rota","Aguardando regularização sistêmica","Encaminhada para auditoria","Aguardando validação","Resolvida","Reaberta","Em análise","Resolvido","Reaberto","Novo","Justificado","Aguardando conferência física","Aguardando atualização do Benner","Aguardando retorno"].map(s=><option key={s}>{s}</option>)}</select></Field>
    <Field label="Observação"><textarea name="note" rows={3} placeholder="Descreva a providência tomada e o próximo passo." maxLength={2000} required/></Field>
    <footer><small>Registro por <b>{user.name}</b></small><Button busy={busy}>Registrar tratativa</Button></footer>
    <details className="case-rule"><summary>Vincular a um critério de conferência</summary>
      <Field label="Critério"><select name="rule"><option value="DOCUMENT">Tratativa do documento</option>{d.rules.filter((r:string)=>r!=='AUD009').map((r:string)=><option key={r} value={r}>{rules[r]}</option>)}</select></Field>
    </details>
    <details className="case-rule" open={['Localizada','Localizada parcialmente','Não localizada','Resolvida','Resolvido','Justificado'].includes(state)||undefined}><summary>Investigação, localização e resolução</summary><div className="ssa-form">
      <datalist id="unshipped-reasons">{policy.data?.reasons.map((s:string)=><option key={s}>{s}</option>)}</datalist><datalist id="unshipped-locations">{policy.data?.locations.map((s:string)=><option key={s}>{s}</option>)}</datalist>
      <Field label="Encaminhar próxima ação para"><select name="delegateId" defaultValue={d.actions.find((a:Row)=>a.rule==='DOCUMENT')?.context?.delegateId||''}><option value="">Sem encaminhamento</option>{team.data?.map((u:Row)=><option value={u.id} key={u.id}>{u.name}</option>)}</select></Field>
      <Field label="Setor"><input name="sector" defaultValue={d.actions.find((a:Row)=>a.rule==='DOCUMENT')?.context?.sector||''} maxLength={100}/></Field><Field label="Prioridade"><select name="priority" defaultValue={d.actions.find((a:Row)=>a.rule==='DOCUMENT')?.context?.priority||'Normal'}>{['Normal','Alta','Urgente'].map(v=><option key={v}>{v}</option>)}</select></Field>
      <Field label="Avaliação da investigação"><select name="assessment"><option value="">Sem avaliação</option>{['Informação complementar','Necessita validação','Possível divergência',...(['ADMIN','SUPERADMIN','SUPERVISOR'].includes(user.role)?['Divergência confirmada']:[])].map(s=><option key={s}>{s}</option>)}</select></Field>
      {['ADMIN','SUPERADMIN','SUPERVISOR'].includes(user.role)&&<Field label="Responsabilidade confirmada pela investigação"><input name="confirmedResponsibility" maxLength={180}/></Field>}
      <Field label="Motivo investigado ou motivo da resolução"><input name="reason" list="unshipped-reasons" maxLength={180}/></Field>
      <Field label="Local conferido"><input name="location" list="unshipped-locations" maxLength={160}/></Field><Field label="Volumes localizados"><input name="located" type="number" min={0}/></Field>
      <Field label="Códigos lidos na busca (um por volume, um por linha)"><textarea name="scans" rows={2} maxLength={8000}/></Field><Field label="Próxima ação"><input name="next" defaultValue={d.actions.find((a:Row)=>a.rule==='DOCUMENT')?.context?.next||''} maxLength={300}/></Field><Field label="Prazo"><input name="due" type="date" defaultValue={d.actions.find((a:Row)=>a.rule==='DOCUMENT')?.context?.due||''}/></Field>
      <Field label="Referência da evidência"><input name="evidence" maxLength={500}/></Field></div></details>
    </form>}
    <section className="case-history" aria-label="Histórico de tratativas">
      <div className="case-history-heading"><h3><Clock3 size={18} aria-hidden="true"/>Histórico de tratativas</h3><span>{d.actions.length} {d.actions.length===1?'registro':'registros'} · mais recentes primeiro</span></div>
      {!d.actions.length&&<p>Nenhuma tratativa registrada.</p>}
      {d.actions.map((a:Row,i:number)=><article className="unshipped-action" key={i}>
        <header><strong className="unshipped-treatment-state" data-state={a.state}>{a.state}</strong><div className="case-action-author"><small>Registrado por <b>{a.name||a.assignee||'Usuário não disponível'}</b></small><time dateTime={a.recorded_at}>{stamp(a.recorded_at)}</time></div></header>
        <p>{a.note}</p>{Object.entries({assessment:'Avaliação',confirmedResponsibility:'Responsabilidade validada',delegateName:'Próxima ação encaminhada para',sector:'Setor',priority:'Prioridade',reason:'Motivo',location:'Local conferido',located:'Volumes localizados',expected:'Volumes esperados na busca',missing:'Volumes faltantes',scans:'Códigos conferidos',next:'Próxima ação',due:'Prazo',evidence:'Evidência'}).map(([key,label])=>a.context?.[key]!=null&&a.context[key]!==''&&<small key={key}>{label}: {a.context[key]}</small>)}
        {a.rule!=='DOCUMENT'&&<small>{rules[a.rule]||a.rule}</small>}
        {a.assignee&&a.assignee!==a.name&&<small>Responsável na época: {a.assignee}</small>}
      </article>)}
    </section>
{can(user,'operational','edit')&&<details className="case-reference"><summary><Paperclip size={18} aria-hidden="true"/>Evidências da tratativa</summary><OperationalAttachments kind="unshipped" id={d.evidenceKey}/></details>}
</div>
  </>}</Result></Modal>;
}
type ClientGroup={dimension:string;label:string};
function Breakdown({groups,initial='document_status',available,onClient}:{groups:Row[];initial?:string;available?:string[];onClient?:(client:ClientGroup)=>void}){
  const [dimension,setDimension]=useState(initial),[unit,setUnit]=useState('documents');
  const labels:Record<string,string>={service_customer:'Tomador do serviço',sender_name:'Remetente',recipient_name:'Destinatário',assignee:'Responsável',reason:'Motivo',physical:'Resultado da busca física',age:'Tempo entre observações na lista',document_status:'Status do documento',latest_occurrence:'Última ocorrência',origin_branch:'Origem',destination_branch:'Destino',destination_state:'UF',destination_city:'Município',operational_route:'Rota',document_type:'Tipo de documento'};
  const selected=groups.filter(g=>g.dimension===dimension).sort((a,b)=>Number(b[unit])-Number(a[unit]));
  const total=selected.reduce((sum,group)=>sum+Number(group[unit]??0),0);
  return <section className="unshipped-chart"><div className="unshipped-chart-head"><h3>Distribuição por {labels[dimension].toLocaleLowerCase('pt-BR')}</h3><div className="unshipped-chart-options">
    <Field label="Agrupar por"><select value={dimension} onChange={e=>setDimension(e.target.value)}>{Object.entries(labels).filter(([k])=>available?available.includes(k):!['service_customer','sender_name','recipient_name'].includes(k)).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field>
    <Field label="Medida"><select value={unit} onChange={e=>setUnit(e.target.value)}><option value="documents">Documentos</option><option value="volumes">Volumes</option></select></Field></div>
    </div>
    {selected.length?<ul className="unshipped-breakdown" key={dimension}>{selected.map(group=>{
      const value=group[unit];
      const share=total&&value!=null?Number(value)/total:0;
      return <ChartPanel as="li" key={group.label}>{onClient&&['service_customer','sender_name','recipient_name'].includes(dimension)?<button type="button" className="text-button unshipped-client-link" aria-haspopup="dialog" onClick={()=>onClient({dimension,label:group.label})}>{group.label}</button>:<span>{group.label}</span>}<span className="unshipped-bar" aria-hidden="true"><i style={{width:(share*100)+'%'}}/></span><b>{value==null?'—':number(Number(value))}</b><small>{total&&value!=null?share.toLocaleString('pt-BR',{style:'percent',maximumFractionDigits:1}):'—'}</small></ChartPanel>;
    })}</ul>:<p>Nenhum documento para os filtros selecionados.</p>}</section>;
}
export function UnshippedPanel(){
  const {user}=usePortal();
  const queryClient=useQueryClient();
  const unshippedQueries={
    queryKey:['ssa',user.id,user.branchId],
    predicate:(query:{queryKey:readonly unknown[]})=>String(query.queryKey[3]).startsWith('imports/unshipped/'),
  };
  const refreshing=useIsFetching(unshippedQueries)>0;
  const [url,navigateUrl]=useSearchParams();
  const pendingUrl=useRef(url);
  pendingUrl.current=url;
  // React Router does not queue functional search-param updates like React state.
  const setUrl=(update:(previous:URLSearchParams)=>URLSearchParams,options?:{replace:boolean})=>{
    pendingUrl.current=update(pendingUrl.current);
    navigateUrl(pendingUrl.current,options);
  };
  const setValue=(key:string,value:string)=>setUrl(previous=>{
    const next=new URLSearchParams(previous);if(value)next.set(key,value);else next.delete(key);return next;
  },{replace:true});
  const search=url.get('q')||'';
  const [querySearch,setQuerySearch]=useState(search);
  const setSearch=(value:string)=>setUrl(previous=>{
    const next=new URLSearchParams(previous);
    if(value)next.set('q',value);else next.delete('q');
    next.delete('page');
    return next;
  },{replace:true});
  // Persist navigation immediately; debounce only the server query.
  useEffect(()=>{
    const timer=window.setTimeout(()=>setQuerySearch(search),250);
    return ()=>window.clearTimeout(timer);
  },[search]);
  const rule=url.get('rule')||'',setRule=(value:string)=>setValue('rule',value);
  const page=positivePage(url.get('page')),setPage=(value:number)=>setValue('page',value===1?'':String(value));
  const filters=Object.fromEntries([...url].filter(([key])=>key.startsWith('f.')).map(([key,value])=>[key.slice(2),value]));
  const setFilters=(values:Record<string,string>)=>setUrl(previous=>{
    const next=new URLSearchParams(previous);
    for(const key of [...next.keys()])if(key.startsWith('f.'))next.delete(key);
    for(const [key,value] of Object.entries(values))if(value)next.set('f.'+key,value);
    return next;
  },{replace:true});
  const scope=['queue','local','all'].includes(url.get('scope')||'')?url.get('scope')!:'queue';
  const setScope=(value:string)=>setValue('scope',value==='queue'?'':value);
  const [filterReset,setFilterReset]=useState(0);
  const view=(Object.hasOwn(caseTabs,url.get('tab')||'')?url.get('tab'):'queue') as keyof typeof caseTabs;
  const setView=(value:keyof typeof caseTabs)=>setValue('tab',value==='queue'?'':value);
  const [detail,setDetail]=useState('');
  const [selectedGroup,setSelectedGroup]=useState<DocumentGroup|null>(null);
  const sensitive=['ADMIN','SUPERADMIN','SUPERVISOR'].includes(user.role);
  const params=new URLSearchParams({...filters,scope,q:querySearch,rule,page:String(page)});
  const query=useRead('imports/unshipped/current?'+params);
  const groupParams=new URLSearchParams(params);
  if(selectedGroup){groupParams.set('clientDimension',selectedGroup.dimension);groupParams.set('clientLabel',selectedGroup.label);}
  const groupedQuery=useRead('imports/unshipped/current?'+groupParams,!!selectedGroup);
  const documentsQuery=selectedGroup?groupedQuery:query;
  const selectRule=(value:string)=>{setRule(value);setPage(1);};
  const clearFilters=()=>{
    setSelectedGroup(null);setQuerySearch('');setFilterReset(value=>value+1);
    setUrl(previous=>{
      const next=new URLSearchParams(previous);
      for(const key of [...next.keys()])
        if(key.startsWith('f.')||['q','rule','page'].includes(key))next.delete(key);
      return next;
    },{replace:true});
  };
  const filtered=!!selectedGroup||!!search||!!rule||Object.keys(filters).length>0;
  return <section className="unshipped-workspace" id="nao-embarcados">
    <header className="unshipped-heading"><div className="unshipped-title"><span className="unshipped-emblem"><PackageOpen size={27} aria-hidden="true"/></span><div><span className="ne-eyebrow">OPERAÇÃO SSA · ACOMPANHAMENTO</span><h1>Tratamento de Não Embarcados</h1><p className="ne-heading-description">Organize por remetente. Confira os documentos. Registre a próxima ação.</p>{query.data?.publishedAt&&<p>Última publicação em {stamp(query.data.publishedAt)}</p>}</div></div><div className="ssa-actions">

      {can(user,'operational','import')&&<Button type="button" onClick={()=>setView('imports')}><FileSpreadsheet size={16}/>Importar planilha</Button>}
      <Button type="button" variant="secondary" busy={refreshing} onClick={()=>{
        void queryClient.refetchQueries({...unshippedQueries,type:'active'});
      }}><RefreshCw size={16} aria-hidden="true"/>Atualizar consulta</Button>
    </div></header>

    {detail&&<DocumentInspection path={detail} close={()=>setDetail('')}/>}
    {query.data?.priorities&&<PriorityCards data={query.data} rule={rule} select={value=>{selectRule(value);setView('queue');}}/>}
    <div className="unshipped-desk ne-desk">
    <div className="unshipped-switch" role="group" aria-label="Visualização da consulta">
      {Object.entries(caseTabs).filter(([k])=>k!=='imports'||can(user,'operational','import')).map(([k,label])=><button key={k} type="button" aria-pressed={view===k} onClick={()=>setView(k as keyof typeof caseTabs)}>{label}</button>)}
    </div>
    {view==='imports'?<div className="ssa-imports"><UnshippedUpload onPublished={()=>{clearFilters();setView('queue');}}/></div>:view!=='queue'?<><UnshippedCases key={view} tab={view} open={setDetail} chart={groups=><Breakdown groups={groups}/>}/></>:<>
    <div className="ne-queue-intro"><div><span className="ne-eyebrow">FILA DE TRABALHO</span><h2>Documentos para acompanhar</h2></div><span>Selecione um documento para abrir a tratativa</span></div><div className="ssa-toolbar unshipped-search"><Field label="Documentos exibidos"><select value={scope} onChange={e=>{setScope(e.target.value);setPage(1);}}><option value="queue">Fila de tratamento de SSA</option><option value="local">SSA → SSA · conferir destino</option><option value="all">Todos os documentos da exportação</option></select></Field><Field label={sensitive?'Documento, nota fiscal, série, filial, rota ou status':'Documento, série, filial atual, rota ou status'}><input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></Field>
      <Field label="Critério de conferência"><select value={rule} onChange={e=>selectRule(e.target.value)}><option value="">Todos</option>{Object.entries(rules).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field>
      <div className="ne-search-actions"><Button type="button" variant="secondary" aria-pressed={filters.document_type==='RPS'} onClick={()=>{const next={...filters};if(next.document_type==='RPS')delete next.document_type;else next.document_type='RPS';setFilters(next);setFilterReset(value=>value+1);setPage(1);}}>Conferir RPS</Button>
      {filtered&&<Button type="button" variant="ghost" onClick={clearFilters}>Limpar filtros</Button>}</div>
    </div>
    <details className="unshipped-more-filters"><summary><SlidersHorizontal size={15} aria-hidden="true"/> Filtros combinados{Object.keys(filters).length>0?' · '+Object.keys(filters).length+' aplicados':''}</summary><form key={filterReset} className="ssa-form" onSubmit={e=>{e.preventDefault();setFilters(Object.fromEntries(Array.from(new FormData(e.currentTarget),([k,v])=>[k,String(v)]).filter(([,v])=>v)));setPage(1);}}>
      {Object.entries({document_number:'Documento',document_series:'Série',document_type:'Tipo',document_status:'Status',latest_occurrence:'Última ocorrência',origin_branch:'Filial de origem',current_branch:'Filial atual',destination_branch:'Filial de destino',destination_city:'Município',destination_state:'UF',operational_route:'Rota operacional',label_route:'Rota etiqueta',...(['ADMIN','SUPERADMIN','SUPERVISOR'].includes(user.role)?{invoice_numbers:'Nota fiscal',sender_name:'Remetente',recipient_name:'Destinatário',service_customer:'Tomador'}:{})}).map(([k,label])=><Field key={k} label={label}><input name={k} maxLength={160} defaultValue={filters[k]}/></Field>)}
      {Object.entries({issued_at:'Emissão',last_movement_at:'Movimentação',expected_delivery_at:'Previsão',source_delay_days:'Dias de atraso',volume_count:'Volumes'}).flatMap(([k,label])=>['from','to'].map(bound=><Field key={k+bound} label={label+(bound==='from'?' de':' até')}><input type={k.endsWith('_at')?'date':'number'} name={k+'_'+bound} defaultValue={filters[k+'_'+bound]}/></Field>))}
      <Button>Aplicar filtros</Button><Button type="button" variant="ghost" onClick={clearFilters}>Limpar seleção</Button></form></details>
    <Result q={query}>{d=>!d?.id?<div className="unshipped-blank"><PackageOpen size={32}/><h3>Nenhuma consulta publicada</h3><p>{can(user,'operational','import')?'Use Importar Não Embarcados para conferir e publicar a primeira planilha.':'A fila será exibida após a primeira publicação.'}</p></div>:<>
      <div className="ne-workbench">
      <details className="ne-grouping">
        <summary>Organizar documentos por grupo</summary>
        <UnshippedDirectory groups={d.groups} sensitive={sensitive} selected={selectedGroup} onSelect={group=>{setSelectedGroup(group);setPage(1);}}/>
      </details>
      <section className="ne-document-pane" aria-label="Documentos do grupo selecionado">
      <header className="ne-selection-heading"><div><span className="ne-eyebrow">{selectedGroup?'GRUPO SELECIONADO':'CONSULTA ATUAL'}</span><h2>{selectedGroup?.label||'Todos os documentos'}</h2></div>{selectedGroup&&<Button type="button" variant="ghost" onClick={()=>{setSelectedGroup(null);setPage(1);}}>Remover grupo</Button>}</header>
      <Result q={documentsQuery}>{rows=><>
      <UnshippedReportTotals total={rows.total} volumes={rows.volumes} cargoValue={rows.cargo_value}>
        {rule&&<span className="ne-filter-chip">{rules[rule]}</span>}
      </UnshippedReportTotals>
      <DocumentRows items={rows.items} sensitive={sensitive} open={line=>setDetail('imports/unshipped/'+rows.id+'/rows/'+line)}/>
      <Pager total={rows.total} size={30} page={page} set={setPage}/>
      </>}</Result></section></div>
    </>}</Result></>}</div></section>;
}
