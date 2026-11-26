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
   {(data.alerts||[]).map((alert:string)=><p className="notice" key={alert}>{alert}</p>)}
   <dl className="ssa-facts">
    {Object.entries({
     'Tamanho do banco':megabytes(data.database.bytes),'Documentos únicos':number(data.database.counts.documents),
     'Viagens identificadas':number(data.database.counts.trips),'Observações históricas':number(data.database.counts.observations),
     'Eventos com hora GPS':number(data.database.counts.gps),'Arquivos temporários do portal':megabytes(data.database.files.bytes),
     'Consultas ativas há mais de 2 s':number(data.database.counts.slowActive),
     'Importações com erro':number(data.benner.queue.failed),'Último backup':stamp(data.backup.last?.finishedAt),
     'Última restauração verificada':stamp(data.backup.lastVerification?.finishedAt),
     'Última referência Benner':stamp(data.benner.last?.referenceAt),'Última captura Apisul':stamp(data.apisul.last),
     'Situação Benner':statusLabel[data.benner.state]||'Indisponível','Situação Apisul':statusLabel[data.apisul.state]||'Indisponível',
    }).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
   </dl>
  </section>}</Result>
  <section className="panel ssa-block"><h2>Fila de conciliação</h2><Result q={queue}>{data=><>
   <Grid rows={data.items} cols={[[ 'Documento',row=><Link to={root+'documentos/'+row.id}>{row.document}</Link>],['Viagem','trip'],['Última referência',row=>stamp(row.reference_at)],['Motivo','reason']]}/>
   {data.total>data.pageSize&&<Pager page={page} size={data.pageSize} total={data.total} set={setPage}/>}
  </>}</Result></section>
 </>;
}
