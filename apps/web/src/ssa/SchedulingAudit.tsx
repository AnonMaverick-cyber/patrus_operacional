import { Button, Field } from '../ui';
import { Head, Grid, Result, stamp, useFilters, useRead } from './common';
import { appointmentStatus } from './appointment-status';

const sources:Record<string,string> = {work:'Tratativas', client:'Clientes', appointment:'Agendamentos', rule:'Regras de usuários'};
const labels:Record<string,string> = {...appointmentStatus, claim:'Assumiu a tratativa', release:'Liberou a tratativa',
  transfer:'Transferiu a tratativa', status:'Alterou o status', clear:'Limpou o status', comment:'Comentou',
  create:'Cadastrou cliente', update:'Atualizou cadastro', appointment_created:'Criou agendamento',
  appointment_changed:'Alterou agendamento', ACTIVE:'Ativo', INACTIVE:'Inativo', SUSPENDED:'Suspenso'};

export function SchedulingAudit() {
  const {params,set,page}=useFilters();
  const source=params.get('source')||'';
  const q=useRead('scheduling-audit?'+new URLSearchParams({source,page:String(page),pageSize:'40'}));
  return <><Head title="Histórico da central de agendamentos" />
    <Field label="Atividade"><select value={source} onChange={e=>set('source',e.target.value)}>
      <option value="">Todas</option>{Object.entries(sources).map(([k,v])=><option key={k} value={k}>{v}</option>)}
    </select></Field>
    <Result q={q}>{data=><><Grid rows={data.rows} cols={[
      ['Data',r=>stamp(r.created_at)],['Atividade',r=>sources[r.source]],['Referência','reference'],
      ['Alteração',r=>labels[r.action]||r.action],['Situação',r=>labels[r.value]||r.value||'—'],['Alterado por','author'],
    ]}/><div className="table-footer">Página {page}<div>
      <Button variant="ghost" disabled={page===1} onClick={()=>set('page',String(page-1))}>Anterior</Button>
      <Button variant="ghost" disabled={!data.hasNext} onClick={()=>set('page',String(page+1))}>Próxima</Button>
    </div></div></>}</Result></>;
}
