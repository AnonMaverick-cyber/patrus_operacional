import { Link, useSearchParams } from 'react-router-dom';
import { Button, Field } from '../ui';
import { number } from '../api';
import { dayLabel, Grid, Head, Result, root, useRead, type Row } from './common';

export function SchedulingReports(){
  const [params,set]=useSearchParams();
  const query=useRead('scheduling-reports?'+params);
  function queue(filter:Record<string,string>){
    const next=new URLSearchParams(params);
    next.set('programmed','all');
    for(const [k,v] of Object.entries(filter))next.set(k,v);
    return root+'agendamento/documentos?'+next;
  }
  return <><Head title="Visão geral do agendamento" sub="Documentos ativos da base publicada, por data de emissão."/>
    <form className="ssa-toolbar" onSubmit={e=>{
      e.preventDefault();const data=new FormData(e.currentTarget),next=new URLSearchParams();
      for(const key of ['issuedFrom','issuedTo'])if(data.get(key))next.set(key,String(data.get(key)));
      set(next);
    }}>
      <Field label="Emissão inicial"><input type="date" name="issuedFrom" defaultValue={params.get('issuedFrom')||''}/></Field>
      <Field label="Emissão final"><input type="date" name="issuedTo" defaultValue={params.get('issuedTo')||''}/></Field>
      <Button type="submit">Aplicar período</Button>
    </form>
    <Result q={query}>{d=><>
      <div className="ssa-kpis">{([
        ['Documentos ativos',d.total,{}],['CT-e',d.cte,{type:'CTE'}],['RPS',d.rps,{type:'RPS'}],
        ['Entrega programada',d.programmed,{programmed:'only'}],['Sem identificação do cliente',d.unidentified,{match:'unidentified'}],
        ['Disponíveis',d.available,{queue:'available'}],['Com responsável',d.assigned,{queue:'team'}],['Concluídos',d.completed,{queue:'completed'}],
      ] as [string,number,Record<string,string>][]).map(([label,total,filter])=><Link className="panel ssa-kpi" key={label} to={queue(filter)}>
        <span>{label}</span><strong>{number(total)}</strong></Link>)}</div>
      <section className="panel ssa-block"><h2>Status das tratativas</h2>
        <Grid rows={d.statuses} cols={[[ 'Status',r=>r.status?<Link to={queue({status:r.status})}>{r.statusLabel||r.status}</Link>:'Sem status'],['Documentos','total'],
          ['Participação',r=><span><meter min={0} max={Math.max(1,d.total)} value={r.total} aria-label="Participação no total"/> {Math.round(100*r.total/Math.max(1,d.total))}%</span>]]}/></section>
      <section className="panel ssa-block"><h2>Clientes com mais documentos</h2>
        <p>{number(d.active_clients)} clientes ativos no cadastro · {number(d.customers)} clientes vinculados no período</p>
        <Grid rows={d.clients} cols={[[ 'Cliente',(r:Row)=><Link to={queue({clientId:r.id})}>{r.name}</Link>],['Documentos','total']]}/></section>
      <section className="panel ssa-block"><h2>Usuários com mais documentos alterados na origem</h2>
        <Grid rows={d.users} cols={[[ 'Usuário',r=><Link to={queue({sourceUser:r.name})}>{r.name}</Link>],['Documentos','total']]}/></section>
      <section className="panel ssa-block"><h2>Tratativas nos últimos 30 dias</h2>
        <Grid rows={d.activity} empty="Nenhuma ação registrada no período." cols={[[ 'Dia',r=>dayLabel(r.day)],['Ações','events'],['Assumidas','claimed'],['Transferidas','transferred']]}/></section>
      <section className="panel ssa-block"><h2>Publicações nos últimos 30 dias</h2>
        <Grid rows={d.imports} empty="Nenhum lote publicado no período." cols={[[ 'Dia',r=>dayLabel(r.day)],['Lotes publicados','batches']]}/></section>
    </>}</Result></>;
}
