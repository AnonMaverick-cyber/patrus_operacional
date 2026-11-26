import {useState} from 'react';
import {usePortal} from '../App';
import {can,save,number} from '../api';
import {Field,Button} from '../ui';
import {Grid,Result,useRead,useWrite,type Row} from './common';
export function OccurrenceSummary(){
 const [dimension,setDimension]=useState('occurrence'),q=useRead('occurrences/analytics?dimension='+dimension),categories=useRead('occurrences/categories'),{user}=usePortal(),{run,busy}=useWrite();
 return <section className="panel ssa-block"><h2>Análise e categorização de ocorrências</h2><Field label="Agrupar ocorrências por"><select value={dimension} onChange={e=>setDimension(e.target.value)}>{Object.entries({occurrence:'Descrição original',category:'Categoria gerencial',branch:'Filial atual',customer:'Cliente destinatário'}).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></Field>
 <Result q={q}>{d=><><p>{d.scope}</p><Grid rows={d.rows} cols={[[ 'Grupo','label'],['Documentos','documents'],['Volumes','volumes'],['Tratamentos resolvidos','resolved'],['Resolução média (h)','resolutionHours']]}/><div className="ssa-charts">{d.rows.slice(0,12).map((r:Row)=><div key={r.label}><span>{r.label} · {number(r.documents)}</span><progress aria-label={'Documentos — '+r.label} value={r.documents} max={Math.max(1,...d.rows.map((r:Row)=>r.documents))}/></div>)}</div></>}</Result>
 {can(user,'operational','approve')&&<details><summary>Categorizar uma descrição original</summary><p>A categoria não altera a ocorrência recebida da base.</p><Result q={categories}>{d=><form className="ssa-form" onSubmit={e=>{e.preventDefault();const form=e.currentTarget,p=Object.fromEntries(new FormData(form));void run(async()=>{await save('/ssa/occurrences/categories',{rules:[...d.rules.filter((r:Row)=>r.original!==p.original),p]},'PATCH');form.reset();},'Categoria salva.');}}><Field label="Descrição original da ocorrência"><input name="original" maxLength={1000} required/></Field><Field label="Categoria gerencial"><input name="category" maxLength={100} required/></Field><Button busy={busy}>Salvar categoria</Button></form>}</Result></details>}</section>;
}
