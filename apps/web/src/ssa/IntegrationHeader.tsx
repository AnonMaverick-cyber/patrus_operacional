import {can} from '../api';
import {usePortal} from '../App';
import {useRead,stamp} from './common';

function SourceTag({label,at,stale,empty='Sem base'}:{label:string;at?:string;stale:boolean;empty?:string}){
 return <span className={'ct-source-tag '+(stale?'warning':'healthy')} title={at?'Última referência válida: '+stamp(at):'Aguardando dados da origem'}><i/>{label}<b>{at?stamp(at):empty}</b></span>;
}

export function IntegrationHeader(){
 const {user}=usePortal(),enabled=user.branch.code==='SSA'&&can(user,'operational'),query=useRead('dashboard',enabled);
 if(!enabled)return null;
 if(query.error)return <div className="ct-header-sources" role="status"><span className="ct-source-tag warning"><i/>Fontes indisponíveis<b>Não foi possível consultar as referências.</b></span></div>;
 if(!query.data)return <div className="ct-header-sources" role="status"><span className="ct-source-tag warning"><i/>Consultando fontes<b>Aguardando resposta do servidor.</b></span></div>;
 const apisul=query.data.integrations.apisul;
 return <div className="ct-header-sources" role="status"><SourceTag label="Benner" at={query.data.referenceAt} stale={query.data.stale}/><SourceTag label={apisul.label||'Apisul'} at={apisul.updatedAt} stale={apisul.stale} empty="Sem captura"/></div>;
}
