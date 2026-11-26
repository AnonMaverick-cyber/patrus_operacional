import {useState} from 'react';
import {Link} from 'react-router-dom';
import {usePortal} from '../App';
import {can,today,save} from '../api';
import {Button,Field} from '../ui';
import {Grid,Head,Pager,Result,stamp,useRead,useWrite,type Col} from './common';
const kinds:Record<string,string>={documents:'Documentos e prazos',yard:'Viagens e descargas',appointments:'Agendamentos',treatments:'Tratamentos'};
export function HistoryPage(){
 const {user}=usePortal(),[day,setDay]=useState(today()),[kind,setKind]=useState('documents'),[filter,setFilter]=useState(''),[page,setPage]=useState(1);
 const summary=useRead('history?day='+day),q=useRead('history/records?'+new URLSearchParams({day,kind,filter,page:String(page),pageSize:'40'})),{run,busy}=useWrite();
 const [period,setPeriod]=useState({from:'',to:'',q:''}),[historyPage,setHistoryPage]=useState(1);
 const observed=useRead('history/observations?'+new URLSearchParams({...period,page:String(historyPage)}),Boolean(period.from));
 const columns:Record<string,Col[]>={documents:[['Documento','number'],['Tipo','type'],['Status da base','status'],['Status local','localStatus'],['Prazo','due'],['Categoria','bucket'],['Volumes','volumes'],['Prioridade','priority'],['Filial atual','branch'],['Viagem','trip'],['Presença física','physical'],['Ocorrência','occurrence']],
  yard:[['Viagem','trip'],['Etapa','status'],['Previstos','expected'],['Confirmados','confirmed'],['Chegada',r=>stamp(r.arrivedAt)],['Início',r=>stamp(r.startedAt)],['Conclusão',r=>stamp(r.finishedAt)]],
  appointments:[['Situação','status'],['Janela inicial',r=>stamp(r.windowStart)],['Janela final',r=>stamp(r.windowEnd)],['Documentos',r=>r.documents?.length||0]],
  treatments:[['Situação','status'],['Providência','note'],['Próxima ação','nextAction'],['Prazo',r=>stamp(r.dueAt)],['Registrado',r=>stamp(r.createdAt)]]};
 return <><Head title="Histórico da operação" sub="Consulta de evidências preservadas, sem substituir o passado pelos dados atuais.">
 {can(user,'operational','export')&&<a className="btn secondary" href={'/api/ssa/reports/snapshot?format=xlsx&day='+day}>Exportar documentos do retrato</a>}
 {day===today()&&can(user,'operational','approve')&&<Button busy={busy} onClick={()=>run(()=>save('/ssa/history/capture',{}),'Retrato do momento preservado. Um retrato existente não é sobrescrito.')}>Preservar retrato de agora</Button>}</Head>
 <section className="panel ssa-block"><Field label="Data operacional"><input type="date" value={day} max={today()} onChange={e=>{if(e.target.value){setDay(e.target.value);setPage(1)}}}/></Field>
 <Result q={summary}>{d=><><p>Primeiro retrato conhecido: {stamp(d.coverageFrom)} · Referência da fonte: {stamp(d.referenceAt)}</p><pre className="ssa-summary">{d.summary}</pre></>}</Result>
 <nav className="ssa-tabs" aria-label="Registros históricos">{Object.entries(kinds).map(([key,label])=><button key={key} aria-current={kind===key?'page':undefined} onClick={()=>{setKind(key);setFilter('');setPage(1)}}>{label}</button>)}</nav>
 {kind==='documents'&&<Field label="Filtro histórico"><select value={filter} onChange={e=>{setFilter(e.target.value);setPage(1)}}><option value="">Todos</option>{Object.entries({open:'Em aberto',overdue:'Vencidos',today:'Venciam no dia',tomorrow:'Venciam no dia seguinte',noDeadline:'Sem prazo',critical:'Prioritários'}).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></Field>}
 <Result q={q}>{d=><>{d.covered?<><p>Captura: {stamp(d.capturedAt)}. As linhas abaixo representam exclusivamente esse momento.</p><Grid cols={columns[kind]} rows={d.items}/><Pager page={page} total={d.total} size={d.pageSize} set={setPage}/></>:<p className="notice">Não há cobertura detalhada nesta data. Retratos antigos podem conter somente os indicadores agregados.</p>}</>}</Result></section>
 <section className="panel ssa-block"><h2>Observações logísticas por período</h2>
  <form className="ssa-form" onSubmit={e=>{
   e.preventDefault();const f=new FormData(e.currentTarget);setHistoryPage(1);
   setPeriod({from:String(f.get('from')),to:String(f.get('to')),q:String(f.get('q')||'')});
  }}>
   <Field label="Início"><input type="date" name="from" max={today()} required defaultValue={today().slice(0,8)+'01'}/></Field>
   <Field label="Fim"><input type="date" name="to" max={today()} required defaultValue={today()}/></Field>
   <Field label="Buscar no período"><input name="q" minLength={3} maxLength={120} placeholder="Documento, viagem, placa, motorista ou filial"/></Field>
   <Button>Consultar período</Button>
  </form>
  {period.from&&<Result q={observed}>{data=>data.batches===0?
   <p className="notice">Nenhuma extração publicada cobre este período.</p>:<>
    <p>{data.batches} lotes publicados no período. Cada linha corresponde a uma observação de fonte.</p>
    <Grid rows={data.items} cols={[[ 'Documento',r=><Link to={'/operacional/documentos/'+r.id}>{r.number}</Link>],
      ['Referência',r=>stamp(r.reference_at)],['Recebimento',r=>stamp(r.received_at)],['Viagem','trip'],
      ['Filial','branch'],['Carreta','trailer'],['Status','status'],['Ausente','missing'],['Fonte','source']]}/>
    {data.total>data.pageSize&&<Pager page={historyPage} size={data.pageSize} total={data.total} set={setHistoryPage}/>}
   </>}</Result>}
 </section></>;
}
