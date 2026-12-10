import './intelligence.css';
import {Link,Route,Routes,Navigate,useLocation} from 'react-router-dom';
import {lazy} from 'react';
import {usePortal} from '../App';
import {AlertSettings,SummarySchedule} from './AlertSettings';
import {CustomerPriorityRules} from './CustomerPriorityRules';
import {TVSettings} from './TVSettings';
import './tv-settings.css';
import {can} from '../api';
import {useLive} from './common';
import {Settings} from './TowerSettings';
import './tower.css';
import {UnshippedPanel} from './Unshipped';
const ControlDashboard=lazy(()=>import('./ControlDashboard').then(m=>({default:m.ControlDashboard})));
const Trips=lazy(()=>import('./TowerTable').then(m=>({default:m.TowerTable})));
const Transfers=lazy(()=>import('./Transfers').then(m=>({default:m.Transfers})));
const HistoryPage=lazy(()=>import('./HistoryPage').then(m=>({default:m.HistoryPage})));
const SystemHealth=lazy(()=>import('./SystemHealth').then(m=>({default:m.SystemHealth})));
const Dashboard=lazy(()=>import('./Insights').then(m=>({default:m.Dashboard})));
const DocumentDetail=lazy(()=>import('./Insights').then(m=>({default:m.DocumentDetail})));
const Documents=lazy(()=>import('./Insights').then(m=>({default:m.Documents})));
const Reports=lazy(()=>import('./Insights').then(m=>({default:m.Reports})));
const TV=lazy(()=>import('./OperationalTV').then(m=>({default:m.TV})));
const SchedulingCenter=lazy(()=>import('./SchedulingCenter').then(m=>({default:m.SchedulingCenter})));
const Tracking=lazy(()=>import('./Tracking').then(m=>({default:m.Tracking})));
const Imports=lazy(()=>import('./Imports').then(m=>({default:m.Imports})));
const Audits=lazy(()=>import('./Audits').then(m=>({default:m.Audits})));
const Distribution=lazy(()=>import('./Workspaces').then(m=>({default:m.Distribution})));
const CustomerWorkspace=lazy(()=>import('./Workspaces').then(m=>({default:m.CustomerWorkspace})));
const ApisulIntegration=lazy(()=>import('./Workspaces').then(m=>({default:m.ApisulIntegration})));
const Productivity=lazy(()=>import('./Workspaces').then(m=>({default:m.Productivity})));
const TripPage=lazy(()=>import('./TripPage').then(m=>({default:m.TripPage})));
const PriorityBoard=lazy(()=>import('./PriorityBoard').then(m=>({default:m.PriorityBoard})));
function PreviousScheduleLink(){
 const {pathname,search,hash}=useLocation();
 const subpath=pathname.slice('/operacional/agendamentos'.length).replace(/^\/+|\/+$/g,'');
 return <Navigate replace to={'/operacional/agendamento/'+(subpath||'calendario')+search+hash}/>;
}
export function Tower(){
 const {user}=usePortal(),allowed=user.branch.code==='SSA'&&can(user,'operational');const liveUnavailable=useLive(allowed);
 if(!allowed)return <h1>Acesso restrito à operação de Salvador</h1>;
 return <div className="ssa">{liveUnavailable&&<p className="notice" role="status">Atualização em tempo real indisponível. As consultas continuam em intervalos regulares.</p>}<Routes><Route index element={<Navigate to="dashboard" replace/>}/><Route path="dashboard" element={<ControlDashboard/>}/><Route path="torre" element={<Trips/>}/><Route path="tratamentos" element={<PriorityBoard/>}/><Route path="viagens/:trip" element={<TripPage/>}/><Route path="distribuicao" element={<Distribution/>}/><Route path="calamo" element={<CustomerWorkspace/>}/><Route path="produtividade" element={<div className="intel-page"><Productivity/></div>}/><Route path="saude" element={['ADMIN','SUPERADMIN'].includes(user.role)?<SystemHealth/>:<h1>Acesso restrito</h1>}/><Route path="integracoes" element={['ADMIN','SUPERADMIN'].includes(user.role)?<ApisulIntegration/>:<h1>Acesso restrito</h1>}/><Route path="transferencias" element={<Transfers/>}/><Route path="nao-embarcados" element={<UnshippedPanel/>}/><Route path="auditorias" element={<Audits/>}/>{['armazem','prioridades','documentos','ocorrencias'].map(v=><Route path={v} key={v} element={<Documents view={v}/>}/>)}<Route path="documentos/:id" element={<DocumentDetail/>}/><Route path="agendamentos/*" element={<PreviousScheduleLink/>}/><Route path="agendamento/*" element={<SchedulingCenter/>}/><Route path="apisul" element={<Tracking/>}/><Route path="relatorios" element={<div className="intel-page"><Reports/></div>}/><Route path="importacoes" element={can(user,'operational','import')?<Imports/>:<h1>Acesso restrito</h1>}/><Route path="historico" element={<div className="intel-page"><HistoryPage/></div>}/><Route path="resumo" element={<div className="intel-page"><Dashboard mode="resumo"/></div>}/><Route path="tv" element={<TV/>}/><Route path="configuracoes" element={['ADMIN','SUPERADMIN'].includes(user.role)?<><Settings/><TVSettings/><AlertSettings/><CustomerPriorityRules/><SummarySchedule/></>:<h1>Acesso restrito</h1>}/><Route path="*" element={<Link to="/operacional/dashboard">Voltar ao dashboard operacional</Link>}/></Routes></div>;
}
export {TV};


