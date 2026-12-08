import {Link} from 'react-router-dom';
import {number} from '../api';
import {Grid,Head,Pager,Result,root,stamp,useRead} from './common';
import {useState} from 'react';

const megabytes=(value:number)=>number(Math.round(value/1024**2))+' MB';
const statusLabel:Record<string,string>={
 healthy:'Em dia',stale:'Desatualizada',failed:'Falhou',unavailable:'Sem dados',
 not_configured:'Não configurada',running:'Em andamento',disabled:'Desativada',
};
export function SystemHealth(){
 const [page,setPage]=useState(1),query=useRead('integrations/health'),queue=useRead('integrations/reconciliation?page='+page);
 return <><Head title="Saúde do Sistema"><Link to={root+'importacoes'}>Central de importações</Link></Head>
  <Result q={query}>{data=><section className="panel ssa-block">
   {(data.alerts||[]).map((alert:string)=><p className="notice amber" key={alert}>{alert}</p>)}
   <div className="health-groups">{Object.entries({
    'Fontes de dados':{
     'Situação Benner':statusLabel[data.benner.state]||'Indisponível','Última referência Benner':stamp(data.benner.last?.referenceAt),
     'Situação Apisul':statusLabel[data.apisul.state]||'Indisponível','Última captura Apisul':stamp(data.apisul.last),
     'Origem da última captura':data.apisul.lastOrigin||'—',
    },
    'Processamento de importações':{
     'Na fila':number(data.benner.queue.queued),'Em processamento':number(data.benner.queue.processing),
     'Aguardando retomada':number(data.benner.queue.recovering),'Com erro':number(data.benner.queue.failed),
    },
    'Recuperação':{
      'Último backup':data.backup.last?.finishedAt?stamp(data.backup.last.finishedAt):'Nenhum backup registrado',
      'Última restauração verificada':data.backup.lastVerification?.finishedAt?stamp(data.backup.lastVerification.finishedAt):'Nenhuma verificação registrada',
    },
    'Banco e armazenamento':{
     'Tamanho do banco':megabytes(data.database.bytes),'Documentos únicos':number(data.database.counts.documents),
     'Viagens identificadas':number(data.database.counts.trips),'Observações históricas':number(data.database.counts.observations),
     'Eventos com hora GPS':number(data.database.counts.gps),'Arquivos temporários do portal':megabytes(data.database.files.bytes),
     'Consultas ativas há mais de 2 s':number(data.database.counts.slowActive),
    },
   }).map(([title,items])=><section key={title}><h2>{title}</h2><dl>
     {Object.entries(items).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
   </dl></section>)}</div>
  </section>}</Result>
  <section className="panel ssa-block"><h2>Fila de conciliação</h2><Result q={queue}>{data=><>
   <Grid rows={data.items} cols={[[ 'Documento',row=><Link to={root+'documentos/'+row.id}>{row.document}</Link>],['Viagem','trip'],['Última referência',row=>stamp(row.reference_at)],['Motivo','reason']]}/>
   {data.total>data.pageSize&&<Pager page={page} size={data.pageSize} total={data.total} set={setPage}/>}
  </>}</Result></section>
 </>;
}
