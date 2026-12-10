import { useState } from 'react';
import { Link } from 'react-router-dom';
import { usePortal } from '../App';
import { can, save } from '../api';
import { Button, Field } from '../ui';
import { Grid, Head, Result, root, stamp, useRead, useWrite } from './common';

const base = 'scheduling-automation';
const conditions = {changed:'Documento acompanhado alterado',client:'Cliente não identificado',user:'Usuário da origem não identificado'};
type Kind = keyof typeof conditions;
type Rule = {kind:Kind;name:string;description:string;enabled:boolean;priority:string;reviewer:string|null;revision:number};
type Reviewer = {id:string;name:string};

function RuleForm({rule,users}:{rule:Rule;users:Reviewer[]}) {
  const {busy,run} = useWrite();
  return <form className="panel ssa-block" onSubmit={e=>{
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    void run(()=>save('/ssa/'+base+'/settings',{...rule,name:data.get('name'),description:data.get('description'),
      enabled:data.has('enabled'),priority:data.get('priority'),reviewer:data.get('reviewer') || null},'PATCH'),'Configuração salva.');
  }}>
    <h3>{conditions[rule.kind]}</h3>
    <div className="ssa-form">
      <Field label="Nome da regra"><input name="name" defaultValue={rule.name} required maxLength={100}/></Field>
      <Field label="Descrição"><input name="description" defaultValue={rule.description} maxLength={500}/></Field>
      <Field label="Prioridade"><select name="priority" defaultValue={rule.priority}>
        <option value="normal">Normal</option><option value="alta">Alta</option>
      </select></Field>
      {rule.kind==='changed' ? <p>Notificar o responsável pelo acompanhamento.</p> :
        <Field label="Responsável pela revisão"><select name="reviewer" defaultValue={rule.reviewer ?? ''} required>
          <option value="">Selecione</option>{users.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}
        </select></Field>}
      <label><input name="enabled" type="checkbox" defaultChecked={rule.enabled}/> Regra ativa</label>
      <Button busy={busy}>Salvar regra</Button>
    </div>
  </form>;
}

function Settings() {
  const q=useRead<{rules:Rule[];users:Reviewer[]}>(base+'/settings');
  return <details className="ssa-block"><summary>Configurar automações</summary>
    <Result q={q}>{({rules,users}:{rules:Rule[];users:Reviewer[]})=>rules.map(rule=>
      <RuleForm key={rule.kind+rule.revision} rule={rule} users={users}/>)}</Result>
  </details>;
}

export function SchedulingAutomation() {
  const {user}=usePortal();
  const [kind,setKind]=useState('');
  const [unread,setUnread]=useState(false);
  const [pages,setPages]=useState<string[]>([]);
  const params=new URLSearchParams();
  if(kind) params.set('kind',kind);
  if(unread) params.set('unread','1');
  if(pages.length) params.set('before',pages[pages.length-1]);
  const history=useRead(base+'/history?'+params);
  const {busy,run}=useWrite();
  return <>
    <Head title="Automações e alertas" sub="Consulte as ocorrências encaminhadas a você."/>
    {can(user,'settings','edit') && <Settings key={user.id+user.branchId}/>}
    <section className="panel ssa-block">
      <h2>Histórico de alertas</h2>
      <div className="ssa-form">
        <Field label="Condição"><select value={kind} onChange={e=>{setKind(e.target.value);setPages([]);}}>
          <option value="">Todas</option>{Object.entries(conditions).map(([key,label])=><option key={key} value={key}>{label}</option>)}
        </select></Field>
        <label><input type="checkbox" checked={unread} onChange={e=>{setUnread(e.target.checked);setPages([]);}}/> Apenas não lidos</label>
      </div>
      <Result q={history}>{data=><>
        <Grid rows={data.items} empty="Nenhum alerta neste filtro." cols={[
          ['Ocorrência',r=>stamp(r.occurred_at)],['Regra',r=>r.rule_name+' · v'+r.revision],
          ['Condição',r=>conditions[r.kind as Kind]],['Registro',r=><Link to={root+'documentos/'+r.document_id}>{r.detail}</Link>],
          ['Prioridade',r=>r.priority==='alta'?'Alta':'Normal'],['Notificado em',r=>stamp(r.delivered_at)],
          ['Leitura',r=>r.read_at ? 'Lido' : <Button variant="ghost" busy={busy}
            onClick={()=>void run(()=>save('/ssa/'+base+'/alerts/'+r.id+'/read',{},'PATCH'))}>Marcar como lido</Button>],
        ]}/>
        <div className="ssa-actions"><Button variant="ghost" disabled={!pages.length} onClick={()=>setPages(p=>p.slice(0,-1))}>Mais recentes</Button>
          <Button variant="ghost" disabled={!data.before} onClick={()=>setPages(p=>[...p,data.before])}>Mais antigos</Button></div>
      </>}</Result>
    </section>
  </>;
}
