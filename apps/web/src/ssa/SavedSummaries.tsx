import {OperationalSummary} from './OperationalSummary';
import {useState} from 'react';
import {today} from '../api';
import {Field} from '../ui';
import {Result,stamp,useRead,type Row} from './common';
export function SavedSummaries(){const [day,setDay]=useState(today()),q=useRead('summaries?day='+day);
 return <section className="panel ssa-block"><h2>Resumos gerados por turno</h2><Field label="Data dos resumos"><input type="date" value={day} max={today()} onChange={e=>{if(e.target.value)setDay(e.target.value)}}/></Field><Result q={q}>{d=><>{d.rows.map((r:Row)=><details key={r.id}><summary>Horário programado: {r.scheduledTime||'Registro anterior'} · Gerado: {stamp(r.generatedAt)}</summary><OperationalSummary text={r.summary}/></details>)}{!d.rows.length&&<p>Nenhum resumo gerado nesta data.</p>}</>}</Result></section>;
}
