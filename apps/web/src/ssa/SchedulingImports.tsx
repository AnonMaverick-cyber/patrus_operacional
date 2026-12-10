import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { usePortal } from '../App';
import { api, can, save } from '../api';
import { Button, Field } from '../ui';
import { Grid, Result, display, stamp, useRead, useWrite, type Row } from './common';
import { isImportProcessing } from './import-feedback';
import { batchLabel, SchedulingComparison, type SchedulingBatch } from './scheduling-imports-comparison';

const metrics: Record<string,string> = {records:'Linhas lidas',valid:'Documentos válidos',inserted:'Novos',
  changed:'Atualizados',unchanged:'Inalterados',duplicates:'Duplicados',invalid:'Inválidos',
  conflicts:'Conflitos',outOfScope:'Outras filiais',older:'Com referência anterior'};
const statuses: Record<string,string> = {PROCESSING:'Em processamento',PREVIEW:'Prévia',PUBLISHED:'Publicado',
  FAILED:'Falhou',REVERTED:'Revertido'};

function BatchReport({batch}:{batch:Row}) {
  return <section aria-label="Relatório do lote"><h3>{batch.filename} · {statuses[batch.status]}</h3>
    <p>Referência {stamp(batch.reference_at)} · Enviado por {batch.username || batch.responsible}</p>
    {isImportProcessing(batch) && <progress aria-label="Processamento do lote"/>}
    {batch.published_at && <p>Publicado em {stamp(batch.published_at)}</p>}
    <dl className="ssa-facts">{Object.entries(metrics).filter(([key]) => batch.stats?.[key] != null)
      .map(([key,label]) => <div key={key}><dt>{label}</dt><dd>{display(batch.stats[key])}</dd></div>)}</dl>
    {batch.stats?.layout && <details><summary>Mapeamento de colunas</summary>
      <p>{batch.stats.layout.recognized} campos padrão reconhecidos em {batch.stats.layout.columns} colunas.</p>
      {!!batch.stats.layout.extra.length && <p>Adicionais: {batch.stats.layout.extra.map((f:Row) => f.label).join(' · ')}</p>}
      {!!batch.stats.layout.missing.length && <p>Ausentes: {batch.stats.layout.missing.map((f:Row) => f.label).join(' · ')}</p>}
    </details>}
    {!!batch.preview?.length && <Grid rows={batch.preview} cols={[[ 'Linha','row_no'],['Documento','number'],
      ['Tipo','type'],['Status de origem','status'],['Volumes','volumes']]}/>}
    {batch.stats?.publishError && <p role="alert">{batch.stats.publishError}</p>}
    {!!batch.errors?.length && <><Grid rows={batch.errors} cols={[[ 'Linha','row_no'],['Inconsistência','reason']]}/>
      <a href={'/api/ssa/imports/'+batch.id+'/errors.csv'} download>Baixar inconsistências</a></>}
  </section>;
}

function SchedulingImportsWorkspace() {
  const {user} = usePortal(), client = useQueryClient(), {run,busy} = useWrite();
  const catalog = useRead<SchedulingBatch[]>('scheduling-imports/batches',true,30000);
  const [paste,setPaste] = useState(''), [reference,setReference] = useState('');
  const [selected,setSelected] = useState(''), [authorized,setAuthorized] = useState('');
  const [notice,setNotice] = useState('');
  const detail = useRead<Row>('imports/'+selected,!!selected,
    catalog.data?.some(b => b.id === selected && b.status === 'PUBLISHED') ? 0 : 2000);
  const batch = detail.data;
  const pending = (catalog.data ?? []).filter(b => b.status !== 'PUBLISHED');
  const eligible = batch?.id === selected && batch?.status === 'PREVIEW' && batch.mode === 'incremental'
    && !batch.auto_publish && batch.stats.valid > 0 && !batch.stats.invalid && !batch.stats.conflicts && !batch.errors?.length;
  function select(id:string) {
    setSelected(id); setAuthorized(''); setNotice('');
  }
  async function preview() {
    select('');
    const form = new FormData();
    form.append('file',new File([paste],'colagem.tsv',{type:'text/tab-separated-values;charset=utf-8'}));
    form.append('referenceAt',new Date(reference+'-03:00').toISOString());
    const received = await api('/ssa/scheduling-imports/preview',{method:'POST',body:form});
    select(received.id);
    setPaste('');
    setNotice(received.duplicate ? 'Conteúdo já recebido. Confira o estado e a referência do lote.' : 'Lote recebido para validação.');
  }
  async function refresh() {
    setNotice('');
    const start = performance.now();
    const publish = eligible && authorized === selected;
    if (publish) {
      const result = await save('/ssa/imports/'+selected+'/publish',{});
      client.setQueryData(['ssa',user.id,user.branchId,'imports/'+selected],result);
      setAuthorized('');
      setNotice('Lote '+selected.slice(0,8)+' publicado por '+user.name+' em '+
        ((performance.now()-start)/1000).toLocaleString('pt-BR',{maximumFractionDigits:1})+' s.');
    } else {
      const {data} = await catalog.refetch({throwOnError:true});
      const count = data?.filter(b => b.status !== 'PUBLISHED').length ?? 0;
      setNotice('Visualização atualizada. '+count+' lote(s) em validação ou prévia. Nenhum lote enviado para publicação.');
    }
  }
  return <div className="ssa-imports">
    <div className="page-heading"><h1>Importações de agendamentos</h1><Link to="/operacional/importacoes">Importar arquivo da base padrão</Link></div>
    <section className="panel ssa-block"><h2>Importação rápida por colagem</h2>
      <form className="ssa-form" onSubmit={e => {e.preventDefault(); void run(preview);}}>
        <Field label="Dados copiados do Excel" hint="Inclua os cabeçalhos da base padrão ou da aba DADOS. Use datas e números no formato brasileiro e copie as chaves completas como texto.">
          <textarea rows={5} required disabled={busy} value={paste}
            onChange={e => {setPaste(e.target.value); select('');}}/>
        </Field>
        <Field label="Data e hora da extração em Salvador">
          <input type="datetime-local" required disabled={busy} value={reference}
            onChange={e => {setReference(e.target.value); select('');}}/>
        </Field>
        <Button type="submit" busy={busy} disabled={!paste.trim() || !reference}>Gerar prévia</Button>
      </form>
    </section>
    <section className="panel ssa-block"><h2>Atualização da base</h2>
      <Result q={catalog}>{() => <Field label="Lote para revisão"><select disabled={busy} value={selected} onChange={e => select(e.target.value)}>
        <option value="">Somente atualizar a visualização</option>
        {selected && !pending.some(b => b.id === selected) && <option value={selected}>{batch?.filename ?? 'Lote selecionado'} · {selected.slice(0,8)}</option>}
        {pending.map(b => <option value={b.id} key={b.id}>{batchLabel(b)} · {statuses[b.status]}</option>)}
      </select></Field>}</Result>
      {selected && <Result q={detail}>{d => <BatchReport batch={d}/>}</Result>}
      {eligible && <label><input type="checkbox" checked={authorized === selected} disabled={busy}
        onChange={e => setAuthorized(e.target.checked ? selected : '')}/> Autorizo publicar o lote {selected.slice(0,8)} na base operacional.</label>}
      <div className="ssa-actions"><Button busy={busy} onClick={() => void run(refresh)}>Atualizar Tudo</Button></div>
      {notice && <p role="status">{notice}</p>}
    </section>
    <Result q={catalog}>{batches => <SchedulingComparison batches={batches}/>}</Result>
  </div>;
}

export function SchedulingImports() {
  const {user} = usePortal();
  if (!can(user,'operational') || !can(user,'operational','import')) return <p>Acesso restrito à importação operacional.</p>;
  return <SchedulingImportsWorkspace key={user.id+user.branchId}/>;
}
