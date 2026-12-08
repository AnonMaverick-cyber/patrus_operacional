import {ChartPanel} from './ChartPanel';
import {GoalSettings} from './GoalSettings';
import { useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { KeyRound, RefreshCw, ShieldCheck, Target } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { usePortal } from '../App';
import { api, can, number, save } from '../api';
import { Button, Field, Modal } from '../ui';
import { Grid, Head, Pager, Result, root, stamp, dayLabel, useFilters, useRead, useWrite, type Row } from './common';
import './workspaces.css';

const distributionLink=(r:Row)=>root+'documentos?'+new URLSearchParams({distributionScope:'1',distributionDriver:r.driver,distributionVehicle:r.vehicle||'',distributionRegion:r.region||'',distributionTrip:r.trip||'',status:r.status,includeDelivered:'true'});

export function Distribution(){
  const {params,set,page}=useFilters(),q=useRead('distribution?'+params);
  return <div className="driver-deliveries"><Head title="Entregas por motorista" sub="Documentos da base Benner por motorista, viagem e situação. O atraso considera o prazo do documento."/>
    <Field label="Buscar motorista, placa, região ou viagem"><input type="search" value={params.get('q')||''} onChange={e=>set('q',e.target.value)}/></Field>
    <Result q={q}>{d=><><div className="delivery-kpis">{[['waiting','Aguardando distribuição'],['inTransit','Distribuídos ou em trânsito'],['returned','Retornos · aguardando redistribuição'],['scheduledRedistribution','Redistribuição agendada'],['overdue','Sem entrega e em atraso'],['delivered','Com entrega confirmada']].map(([key,label])=><article key={key} className="panel"><span>{label}</span><strong>{d.summary[key]==null ? '—' : number(d.summary[key])}</strong></article>)}</div>
    <section aria-label="Entregas por motorista e viagem" className="delivery-routes">{d.items.map((row:Row)=><article className="panel" key={distributionLink(row)}>
      <header><h2>{row.driver==='Não informado' ? 'Sem motorista informado' : row.driver}</h2><span>{row.status}</span></header>
      <p>{[row.vehicle, row.trip && 'Viagem '+row.trip, row.region].filter(Boolean).join(' · ')}</p>
      {row.status==='Aguardando Redistribuição' && <p><strong>{number(row.pending)} {row.pending===1 ? 'documento de retorno' : 'documentos de retorno'}</strong></p>}
      <label>{number(row.delivered)} de {number(row.documents)} documentos com entrega confirmada
        <ChartPanel as="span" className="delivery-progress"><progress value={row.delivered} max={row.documents}/></ChartPanel></label>
      <footer><span>{number(row.pending)} sem entrega confirmada · <strong>{number(row.overdue)} em atraso</strong></span><Link to={distributionLink(row)}>Ver documentos</Link></footer>
    </article>)}</section>{!d.items.length&&<p role="status">{params.get('q')?'Nenhuma entrega corresponde à busca. Limpe o termo para consultar a base.':'Não há entregas por motorista disponíveis na base publicada.'}</p>}
    <Pager total={d.total} page={page} size={d.pageSize} set={n=>set('page',String(n))}/></>}</Result></div>;
}
export function CustomerWorkspace(){
  const {user}=usePortal(),{params,set,page}=useFilters(),q=useRead('customers?'+params),{run,busy}=useWrite();
  const [file,setFile]=useState<File|null>(null),[preview,setPreview]=useState<Row|null>(null),[editing,setEditing]=useState<Row|null>(null);
  const admin=['ADMIN','SUPERADMIN'].includes(user.role);
  const upload=async(confirm:boolean)=>{
    if(!file)throw new Error('Selecione a planilha.');
    const form=new FormData();form.append('file',file);form.append('confirm',String(confirm));if(confirm)form.append('previewHash',preview?.previewHash||'');
    const result=await api('/ssa/imports/customers',{method:'POST',body:form});
    if(confirm){setPreview(null);setFile(null);await q.refetch();}else setPreview(result);
  };
  return <div className="customer-workspace"><Head title="Calamo / Boticário" sub="Cadastro de lojas e documentos relacionados por CNPJ do destinatário.">
    {admin&&can(user,'operational','import')&&<a className="button secondary" href="#importar-lojas">Importar cadastro de lojas</a>}
  </Head>
    <Result q={q}>{d=><><div className="ssa-kpis"><Link className="panel ssa-kpi" to="#lojas"><span>Lojas cadastradas</span><strong>{number(d.total)}</strong></Link><article className="panel ssa-kpi"><span>Documentos identificados</span><strong>{number(d.documents.reduce((n:number,r:Row)=>n+r.documents,0))}</strong></article><article className="panel ssa-kpi"><span>Documentos vencidos</span><strong>{number(d.documents.reduce((n:number,r:Row)=>n+r.overdue,0))}</strong></article></div>
      <section className="panel ssa-block"><h2>Documentos por loja</h2><p>As classificações originais, incluindo inserir e Ñ É AG, permanecem literais até homologação. Elas não confirmam agendamento nem geram alteração no Benner.</p><Grid rows={d.documents} cols={[[ 'Loja',r=><Link to={root+'documentos?filter=open&clientCnpj='+r.cnpj}>{r.name}</Link>],['Classificação original','classification'],['Documentos','documents'],['Volumes','volumes'],['Vencidos','overdue'],['Com ocorrência','occurrences'],['Sem ocorrência','awaitingOccurrence'],['Em transferência','transfer'],['A conferir agendamento','scheduling']]}/></section>
      <section className="panel" id="lojas"><div className="ssa-toolbar"><Field label="Buscar loja"><input value={params.get('q')||''} onChange={e=>set('q',e.target.value)}/></Field></div><Grid rows={d.stores} cols={[[ 'CNPJ',r=><Link to={root+'documentos?clientCnpj='+r.cnpj}>{r.cnpj}</Link>],['SAP','sapCode'],['Código da loja','storeCode'],['Loja','name'],['OCC original','classification'],['Endereço de agenda',r=>r.agendaSource?.address],['Tipo de agenda',r=>r.agendaSource?.contact],['Exigência da fonte',r=>r.agendaSource?.requirement],['Canal',r=>r.agendaSource?.channel],['Procedimento','procedure'],['Agendamento',r=>r.schedulingRequired==null?'A homologar':r.schedulingRequired?'Necessário':'Dispensado'],['Arquivo de origem','sourceFile'],['Ações',r=>admin?<button className="text-button" onClick={()=>setEditing(r)}>Editar procedimento</button>:'Consulta']]}/><Pager total={d.total} page={page} size={d.pageSize} set={n=>set('page',String(n))}/></section></>}</Result>
    {admin&&can(user,'operational','import')&&<section className="panel ssa-block" id="importar-lojas"><h2>Importar cadastros e relatórios auxiliares</h2><p>Cadastre as lojas para relacionar os documentos pelo CNPJ do destinatário.</p><form className="ssa-form" onSubmit={e=>{e.preventDefault();void run(()=>upload(false),'Cadastro conferido.');}}><Field label="Cadastro de lojas (XLSX) ou Cli Agendados (XLSM)"><input type="file" accept=".xlsx,.xlsm" required onChange={e=>{setFile(e.target.files?.[0]||null);setPreview(null);}}/></Field><Button busy={busy}>Conferir arquivo</Button></form></section>}
    {preview&&<Modal title="Conferir cadastro de lojas" wide onClose={()=>setPreview(null)}>{preview.occurrenceRows>0&&<p>{preview.occurrenceRows} pendências do relatório complementar</p>}{preview.catalog&&<div><p>{preview.catalog.cargo} CNPJs de operações · {preview.catalog.vehicles} placas válidas</p>{preview.catalog.warnings.map((warning:string)=><p key={warning}>{warning}</p>)}</div>}<p>{preview.count} lojas. As classificações serão preservadas conforme a origem.{preview.previewLimited?' Exibindo as primeiras 200 linhas.':''}</p><Grid rows={preview.rows} cols={[[ 'CNPJ','cnpj'],['Loja','name'],['OCC original','classification'],['SAP','sap'],['Código','store']]}/><Button busy={busy} onClick={()=>run(()=>upload(true),'Cadastro de lojas atualizado.')}>Confirmar importação</Button></Modal>}
    {editing&&<Modal title={'Procedimento · '+editing.name} onClose={()=>setEditing(null)}><form className="ssa-form" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);void run(async()=>{await save('/ssa/customers/'+editing.id,{procedure:String(f.get('procedure')),schedulingRequired:f.get('scheduling')==='unknown'?null:f.get('scheduling')==='yes',revision:editing.revision},'PATCH');setEditing(null);await q.refetch();},'Procedimento atualizado.');}}><Field label="Procedimento operacional"><textarea name="procedure" maxLength={4000} defaultValue={editing.procedure}/></Field><Field label="Necessidade de agendamento"><select name="scheduling" defaultValue={editing.schedulingRequired==null?'unknown':editing.schedulingRequired?'yes':'no'}><option value="unknown">A homologar</option><option value="yes">Necessário</option><option value="no">Dispensado</option></select></Field><Button busy={busy}>Salvar procedimento</Button></form></Modal>}
  </div>;
}

function HourlyCompletions({ rows }: { rows: Row[] }) {
  const peak = Math.max(1, ...rows.map(row => Number(row.completed) || 0));
  return <ChartPanel className="workspace-heatmap">{Array.from({ length: 24 }, (_, hour) => {
    const point = rows.find(row => row.hour === hour);
    const count = Number(point?.completed) || 0;
    const shade = count ? 8 + Math.round(24 * count / peak) : 0;
    return <div key={hour} title={hour + 'h: ' + number(count) + ' descargas, ' + number(point?.volumes || 0) + ' volumes'}
      style={{ '--hour-delay':hour*14+'ms', background: 'color-mix(in srgb, var(--orange) ' + shade + '%, var(--surface))' } as CSSProperties}>
      <span>{String(hour).padStart(2,'0')}h</span><strong>{number(count)}</strong>
    </div>;
  })}</ChartPanel>;
}

export function Productivity(){
  const {user}=usePortal(),{params,set}=useFilters(),q=useRead('productivity?'+params),{run,busy}=useWrite();
  const [editing,setEditing]=useState(false);
  return <><Head title="Produtividade e indicadores" sub="Resultados calculados a partir dos registros físicos de descarga e liberação."/>
    <section className="panel ssa-block"><Field label="Data operacional"><input type="date" value={params.get('day')||new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bahia'}).format(new Date())} onChange={e=>set('day',e.target.value)}/></Field></section>
    <Result q={q}>{d=><><h2>Resultados do dia</h2><p>{d.scope}</p><div className="ssa-kpis">{d.definitions.map((metric:Row)=><article className="panel ssa-kpi" key={metric.key} title={metric.formula}><span>{metric.label}</span><strong>{d.current[metric.key]==null?'—':number(d.current[metric.key])}</strong><small>{metric.unit}</small><small className="intel-comparison">Dia anterior ({dayLabel(d.previousDay)}): {d.previous[metric.key]==null?'—':number(d.previous[metric.key])}</small></article>)}</div>
      <div className="workspace-chart-grid"><ChartPanel as="section" className="panel ssa-block"><h2>Evolução das descargas registradas</h2><p>Até 30 dias com registros; dias sem operação registrada são omitidos.</p>{d.series.length?<ResponsiveContainer width="100%" height={240}><LineChart data={d.series}><CartesianGrid stroke="var(--border)" strokeDasharray="3 3"/><XAxis dataKey="day" tickFormatter={dayLabel} tick={{fontSize:11,fill:'var(--muted)'}}/><YAxis tick={{fill:'var(--muted)'}}/><Tooltip labelFormatter={label=>dayLabel(String(label))} contentStyle={{background:'var(--surface)',color:'var(--text)',borderColor:'var(--border)'}}/><Line isAnimationActive={false} name="Descargas concluídas" dataKey="completed" stroke="var(--red)" strokeWidth={2}/></LineChart></ResponsiveContainer>:<p className="chart-empty" role="status">Ainda não há descargas registradas para apresentar a evolução.</p>}</ChartPanel>
      <ChartPanel as="section" className="panel ssa-block"><h2>Volumes por turno de conclusão</h2>{d.shifts.some((shift:Row)=>shift.volumes>0)?<ResponsiveContainer width="100%" height={240}><BarChart data={d.shifts}><CartesianGrid stroke="var(--border)" vertical={false}/><XAxis dataKey="shift" tick={{fontSize:11,fill:'var(--muted)'}}/><YAxis tick={{fill:'var(--muted)'}}/><Tooltip contentStyle={{background:'var(--surface)',color:'var(--text)',borderColor:'var(--border)'}}/><Bar isAnimationActive={false} name="Volumes conferidos" dataKey="volumes" fill="var(--brand-action)" radius={[4,4,0,0]}/></BarChart></ResponsiveContainer>:<p className="chart-empty" role="status">Nenhum volume conferido nos turnos deste dia.</p>}</ChartPanel></div>
      <section className="panel ssa-block"><h2>Conclusões por horário</h2><HourlyCompletions rows={d.heatmap}/></section>
      <section className="panel ssa-block"><div className="ssa-actions"><h2>Metas cadastradas pela administração</h2>{['ADMIN','SUPERADMIN'].includes(user.role)&&can(user,'operational','edit')&&<Button variant="secondary" onClick={()=>setEditing(true)}><Target size={16}/>Configurar metas</Button>}</div>{d.goals.length?<Grid rows={d.goals} cols={[[ 'Indicador',r=>d.definitions.find((x:Row)=>x.key===r.metric)?.label],['Meta',r=>(r.direction==='atMost'?'Até ':'Pelo menos ')+number(r.target)],['Resultado',r=>d.current[r.metric]==null?'Sem duração válida':number(d.current[r.metric])],['Acompanhamento',r=>d.current[r.metric]==null?'Indisponível':(r.direction==='atMost'?d.current[r.metric]<=r.target:d.current[r.metric]>=r.target)?'Meta atingida':'Em acompanhamento']]}/>:<p>Nenhuma meta corporativa cadastrada.</p>}</section>
      <details className="panel ssa-block"><summary>Como os indicadores são calculados</summary><dl className="ssa-facts">{d.definitions.map((m:Row)=><div key={m.key}><dt>{m.label} ({m.unit})</dt><dd>{m.formula}</dd></div>)}</dl></details>
      {editing&&<GoalSettings definitions={d.definitions} goals={d.goals} close={()=>setEditing(false)}/>}
    </>}</Result></>;
}
export function ApisulIntegration(){
  const q=useRead('integrations/apisul'),{run,busy}=useWrite(),[show,setShow]=useState(false);
  return <><Head title="Integração Apisul" sub="Visão Logística · Salvador — SSA"><ShieldCheck size={22}/></Head><Result q={q}>{d=><>
    <p className={'ssa-source '+(d.stale?'stale':'')} role="status">{d.running?'Coleta em andamento · ':''}{d.label}</p>
    <div className="ssa-kpis">{[[d.enabled?'Ativa':'Desativada','Integração'],[d.count,'Viagens na última captura'],[d.errors,'Falhas no histórico recente']].map(([v,l])=><article className="panel ssa-kpi" key={l}><span>{l}</span><strong>{v}</strong></article>)}</div>
    <section className="panel ssa-block"><h2>Conexão autorizada</h2><dl className="ssa-facts">{[['Ambiente',d.url],['Destino',d.destination],['Última captura',stamp(d.last)],['Próxima verificação',stamp(d.next)],['Credenciais',d.credentialSource]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    {d.setupIssue&&<p className="notice" role="status">{d.setupIssue}</p>}
    <form className="ssa-form" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);const p:Row={enabled:f.get('enabled')==='on',minutes:Number(f.get('minutes')),mode:f.get('mode')};if(f.get('username'))p.username=f.get('username');if(f.get('password'))p.password=f.get('password');void run(async()=>{await save('/ssa/integrations/apisul',p,'PATCH');await q.refetch();},'Configuração salva.');}}>
      <fieldset><legend>Coleta e frequência</legend><Field label="Fonte de coleta"><select name="mode" defaultValue={d.mode}><option value="browser">Coletor do navegador</option><option value="corporate">Captura corporativa SQLite</option><option value="manual">Manual</option></select></Field>
      <Field label="Intervalo de atualização"><select name="minutes" defaultValue={d.minutes}>{[5,10,15,30,60].map(n=><option key={n} value={n}>{n} minutos</option>)}</select></Field><label><input type="checkbox" name="enabled" defaultChecked={d.enabled}/> Ativar integração</label></fieldset>
      <fieldset><legend>Credenciais</legend>
      <Field label="Usuário autorizado"><input name="username" defaultValue={d.username} autoComplete="off" placeholder="Configurado no coletor local"/></Field><Field label="Atualizar senha" hint="A senha cadastrada permanece protegida no servidor."><input name="password" type={show?'text':'password'} autoComplete="new-password"/><button type="button" className="text-button" onClick={()=>setShow(!show)}>{show?'Ocultar':'Mostrar'}</button></Field>
      </fieldset><Button busy={busy}><KeyRound size={15}/>Salvar configuração</Button>
    </form><div className="ssa-actions"><Button disabled={!d.enabled} busy={busy||d.running} onClick={()=>run(async()=>{const result=await save('/ssa/tracking/sync',{});if(result.status!=='SUCCESS')throw new Error(result.message||'Coleta já está em andamento.');await q.refetch();},'Consulta Apisul publicada.') }><RefreshCw size={15}/>Sincronizar agora</Button><Link to={root+'apisul'}>Conferir posições e correspondências</Link></div></section>
    <section className="panel ssa-block"><h2>Histórico de sincronizações</h2><Grid rows={d.runs} cols={[[ 'Início',r=>stamp(r.createdAt)],['Captura',r=>stamp(r.capturedAt)],['Viagens','count'],['Resultado','status'],['Detalhes','message']]}/></section>
  </>}</Result></>;
}
