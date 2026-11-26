import {useState} from 'react';
import {Link} from 'react-router-dom';
import {Button} from '../ui';
import {AppointmentForm} from './Local';
import {Grid,Pager,Result,root,useRead,type Row} from './common';
export function AppointmentSuggestions(){
 const [page,setPage]=useState(1),[draft,setDraft]=useState<Row|null>(null);
 const q=useRead('appointment-suggestions?page='+page+'&pageSize=20');
 return <section className="panel ssa-block"><h2>Sugestões extraídas da base</h2><p>Datas e horários em observações exigem conferência. Nenhuma sugestão confirma automaticamente um agendamento; datas sem ano permanecem indefinidas.</p>
 <Result q={q}>{d=><><Grid rows={d.items} cols={[[ 'Documento',r=><Link to={root+'documentos/'+r.id}>{r.type} {r.number}</Link>],['Cliente','customer'],['Filial atual','branch'],['Volumes','volumes'],['Evidências',r=><details><summary>{r.hints.length} sinal(is)</summary>{r.hints.map((h:Row,i:number)=><p key={i}>{h.field}: {h.text}<br/>Data: {h.date||'Não determinada'} · Horário: {h.time||'Não determinado'}</p>)}</details>],['Ação',r=><Button variant="ghost" onClick={()=>setDraft({documents:[r.id],document_numbers:[r.number],status:'needed',details:{customer:r.customer},note:r.hints.map((h:Row)=>h.field+': '+h.text).join('\n').slice(0,2000)})}>Conferir e cadastrar</Button>]]}/><Pager page={page} total={d.total} size={d.pageSize} set={setPage}/></>}</Result>
 {draft&&<AppointmentForm record={draft} close={()=>{setDraft(null);void q.refetch();}}/>}</section>;
}
