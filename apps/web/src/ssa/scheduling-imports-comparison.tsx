import { useState } from 'react';
import { Field } from '../ui';
import { Grid, Pager, Result, display, stamp, useRead, type Row } from './common';

export type SchedulingBatch = {id:string;filename:string;status:string;reference_at:string;mode:string};
export function batchLabel(batch: SchedulingBatch) {
  return batch.filename + ' · ' + stamp(batch.reference_at) + ' · ' + batch.id.slice(0,8);
}
const kinds = { modified:'Modificados', added:'Novos', absent:'Ausentes', unchanged:'Inalterados' };
const value = (v:unknown) => v === undefined ? 'Ausente da origem' : v === null ? 'Em branco' :
  typeof v === 'object' ? JSON.stringify(v) : display(v);

export function SchedulingComparison({ batches }: {batches:SchedulingBatch[]}) {
  const [before,setBefore] = useState(''), [after,setAfter] = useState('');
  const [kind,setKind] = useState<keyof typeof kinds>('modified'), [page,setPage] = useState(1);
  const ready = !!before && !!after && before !== after;
  const query = useRead('scheduling-imports/compare?' + new URLSearchParams({before,after,kind,page:String(page)}),ready,0);
  const published = batches.filter(batch => batch.status === 'PUBLISHED');
  return <section className="panel ssa-block"><h2>Comparar bases</h2>
    <p>Compare os documentos presentes em duas importações publicadas. Um documento ausente do segundo lote pode continuar ativo na operação.</p>
    <div className="ssa-form">
      {(['Antes','Depois'] as const).map(label => {
        const first = label === 'Antes';
        return <Field label={label} key={label}><select value={first ? before : after}
          onChange={e => { (first ? setBefore : setAfter)(e.target.value); setPage(1); }}>
          <option value="">Selecione um lote publicado</option>
          {published.map(batch => <option key={batch.id} value={batch.id}
            disabled={batch.id === (first ? after : before)}>{batchLabel(batch)}</option>)}
        </select></Field>;
      })}
    </div>
    {ready && <><Field label="Documentos na comparação"><select value={kind} onChange={e => {
      setKind(e.target.value as keyof typeof kinds); setPage(1);
    }}>{Object.entries(kinds).map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
    <Result q={query}>{result => <><dl className="ssa-facts">{Object.entries(kinds).map(([key,label]) =>
      <div key={key}><dt>{label}</dt><dd>{display(result.counts[key])}</dd></div>)}</dl>
      <Grid rows={result.items} empty="Nenhum documento nesta categoria." cols={[
        ['Documento','number'],['Série','series'],['Tipo','type'],['Filial de emissão','issuer'],
        ['Campos',r => r.fields.length ? <details><summary>Ver antes e depois ({r.fields.length})</summary>
          <Grid rows={r.fields} cols={[[ 'Campo','label'],['Antes',(f:Row) => value(f.before)],
            ['Depois',(f:Row) => value(f.after)]]}/></details> : 'Campos iguais'],
      ]}/><Pager page={page} total={result.total} size={result.pageSize} set={setPage}/>
    </>}</Result></>}
  </section>;
}
