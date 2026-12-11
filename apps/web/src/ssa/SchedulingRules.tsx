import { useState } from 'react';
import { Link } from 'react-router-dom';
import { usePortal } from '../App';
import { can, query, save } from '../api';
import { Button, Field } from '../ui';
import { Grid, Head, Pager, Result, root, useRead, useWrite } from './common';
import { SchedulingRulesWorkbook, ruleLabel, type Classification } from './scheduling-rules-workbook';

type Rule = {key:string; sourceUser:string; classification:Classification; needsReview:boolean;
  revision:number; documents:number; programmed:number; otherDocuments:number; inSsa:number};
const classes:Classification[] = ['SIM','NAO','UNCLASSIFIED'];
const options = classes.map(value=><option key={value} value={value}>{ruleLabel(value)}</option>);
const status = (r: Pick<Rule,'classification'|'needsReview'>) =>
  ruleLabel(r.classification) + (r.needsReview ? ' · Em revisão' : ' · Revisada');

function History({sourceUser}:{sourceUser:string}) {
  const [cursors,setCursors] = useState<number[]>([]);
  const q = useRead('scheduling-rules/history?'+query({sourceUser,before:cursors.at(-1)}));
  return <section className="panel ssa-block"><h2>Histórico de {sourceUser}</h2>
    <Result q={q}>{history=><>
      <Grid rows={history.items} empty="Nenhuma alteração registrada para este usuário." cols={[
        ['Revisão',r=>r.after.revision],['Data',r=>new Date(r.createdAt).toLocaleString('pt-BR',{timeZone:'America/Bahia'})],
        ['Autor no portal',r=>r.after.actorName],['Anterior',r=>status(r.before)],['Atual',r=>status(r.after)],
        ['Origem',r=>r.after.origin==='planilha'?'Planilha':'Manual'],
      ]}/>
      {(!!cursors.length || !!history.before) && <div className="ssa-actions">
        <Button variant="ghost" disabled={!cursors.length} onClick={()=>setCursors(c=>c.slice(0,-1))}>Mais recentes</Button>
        <Button variant="ghost" disabled={!history.before} onClick={()=>setCursors(c=>[...c,history.before])}>Mais antigas</Button>
      </div>}
    </>}</Result>
  </section>;
}

function RuleEditor({rule,onClose,reload}:{rule:Rule;onClose:()=>void;reload:()=>unknown}) {
  const {busy,run} = useWrite();
  const [classification,setClassification] = useState(rule.classification);
  const [needsReview,setReview] = useState(rule.needsReview);
  return <form className="panel ssa-block" onSubmit={event=>{
    event.preventDefault();
    void run(async()=>{
      try {
        await save('/ssa/scheduling-rules',{sourceUser:rule.sourceUser,revision:rule.revision,classification,needsReview},'PATCH');
      } catch(error) {
        if ((error as {status?:number}).status===409) { onClose(); void reload(); }
        throw error;
      }
      onClose();
    },'Regra atualizada.');
  }}>
    <h2>Revisar {rule.sourceUser}</h2>
    <Field label="Classificação"><select value={classification} onChange={e=>setClassification(e.target.value as Classification)}>{options}</select></Field>
    <label><input type="checkbox" checked={needsReview} onChange={e=>setReview(e.target.checked)}/> Manter pendente de revisão</label>
    <div className="ssa-actions">
      <Button busy={busy} disabled={classification===rule.classification && needsReview===rule.needsReview}>Salvar regra</Button>
      <Button variant="ghost" type="button" disabled={busy} onClick={onClose}>Cancelar</Button>
    </div>
  </form>;
}

function RulesForBranch({editable}:{editable:boolean}) {
  const q = useRead<Rule[]>('scheduling-rules');
  const [search,setSearch] = useState('');
  const [filter,setFilter] = useState('');
  const [page,setPage] = useState(1);
  const [edit,setEdit] = useState<Rule>();
  const [history,setHistory] = useState('');
  const rows = (q.data ?? []).filter(r=>
    r.sourceUser.toLocaleLowerCase('pt-BR').includes(search.toLocaleLowerCase('pt-BR').trim()) &&
    (!filter || r.classification===filter || (filter==='review' && r.needsReview) ||
      (filter==='programmed' && r.programmed>0) || filter==='volume'));
  if (filter==='volume') rows.sort((a,b)=>b.documents-a.documents || a.key.localeCompare(b.key));
  const current = Math.min(page,Math.max(1,Math.ceil(rows.length/25)));
  return <>
    <Head title="Usuários da origem" sub="Regras do campo Usuário alterou na base da filial. Novos usuários aguardam revisão.">
      <Link to={root+'agendamento/documentos?sourceUserRule=SIM'}>Ver documentos dos usuários SIM</Link>
    </Head>
    <section className="panel ssa-block">
      <div className="ssa-form">
        <Field label="Pesquisar usuário da origem"><input type="search" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/></Field>
        <Field label="Filtrar usuários"><select value={filter} onChange={e=>{setFilter(e.target.value);setPage(1);}}>
          <option value="">Todos</option>{options}<option value="review">Pendentes de revisão</option>
          <option value="programmed">Com entrega programada</option><option value="volume">Mais documentos</option>
        </select></Field>
      </div>
      <Result q={q}>{()=><>
        <Grid rows={rows.slice((current-1)*25,current*25)} cols={[
          ['Usuário da origem','sourceUser'],['Classificação',r=>ruleLabel(r.classification)],
          ['Revisão',r=>r.needsReview?'Pendente':'Concluída'],['Documentos','documents'],['Entrega programada','programmed'],
          ['Demais documentos','otherDocuments'],['Na filial SSA','inSsa'],
          ['Ações',r=><div className="ssa-actions">
            {editable && <Button variant="ghost" onClick={()=>{setEdit(r as Rule);setHistory('');}}>Revisar {r.sourceUser}</Button>}
            <Button variant="ghost" onClick={()=>{setHistory(r.sourceUser);setEdit(undefined);}}>Histórico de {r.sourceUser}</Button>
          </div>],
        ]}/>
        <Pager page={current} total={rows.length} size={25} set={setPage}/>
      </>}</Result>
    </section>
    {editable && edit && <RuleEditor key={edit.key+':'+edit.revision} rule={edit} onClose={()=>setEdit(undefined)} reload={q.refetch}/>}
    {history && <History key={history} sourceUser={history}/>}
    {editable && <SchedulingRulesWorkbook/>}
  </>;
}

export function SchedulingRules() {
  const {user} = usePortal();
  return <RulesForBranch key={user.id+':'+user.branchId} editable={can(user,'settings','edit')}/>;
}
