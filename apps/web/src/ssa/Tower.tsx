import {Link,Route,Routes,Navigate} from 'react-router-dom';
import {lazy} from 'react';
import {usePortal} from '../App';
import {AlertSettings,SummarySchedule} from './AlertSettings';
import {CustomerPriorityRules} from './CustomerPriorityRules';
import {TVSettings} from './TVSettings';
import './tv-settings.css';
import {can,roleNames} from '../api';
import {Field} from '../ui';
import {Head,Result,WriteForm,useLive,useRead} from './common';
import './tower.css';
import {UnshippedPanel} from './Unshipped';
const ControlDashboard=lazy(()=>import('./ControlDashboard').then(m=>({default:m.ControlDashboard})));
const Trips=lazy(()=>import('./TowerTable').then(m=>({default:m.TowerTable})));
const HistoryPage=lazy(()=>import('./HistoryPage').then(m=>({default:m.HistoryPage})));
const SystemHealth=lazy(()=>import('./SystemHealth').then(m=>({default:m.SystemHealth})));
const Dashboard=lazy(()=>import('./Insights').then(m=>({default:m.Dashboard})));
const DocumentDetail=lazy(()=>import('./Insights').then(m=>({default:m.DocumentDetail})));
const Documents=lazy(()=>import('./Insights').then(m=>({default:m.Documents})));
const Reports=lazy(()=>import('./Insights').then(m=>({default:m.Reports})));
const TV=lazy(()=>import('./OperationalTV').then(m=>({default:m.TV})));
const Yard=lazy(()=>import('./Local').then(m=>({default:m.Yard})));
const AppointmentCalendar=lazy(()=>import('./AppointmentCalendar').then(m=>({default:m.AppointmentCalendar})));
const Tracking=lazy(()=>import('./Tracking').then(m=>({default:m.Tracking})));
const Imports=lazy(()=>import('./Imports').then(m=>({default:m.Imports})));
const Distribution=lazy(()=>import('./Workspaces').then(m=>({default:m.Distribution})));
const CustomerWorkspace=lazy(()=>import('./Workspaces').then(m=>({default:m.CustomerWorkspace})));
const ApisulIntegration=lazy(()=>import('./Workspaces').then(m=>({default:m.ApisulIntegration})));
const Productivity=lazy(()=>import('./Workspaces').then(m=>({default:m.Productivity})));
const TripPage=lazy(()=>import('./TripPage').then(m=>({default:m.TripPage})));
const PriorityBoard=lazy(()=>import('./PriorityBoard').then(m=>({default:m.PriorityBoard})));
const labels:Record<string,string>={syncMinutes:'Intervalo de reconciliação (min)',apisulMinutes:'Intervalo Apisul (min)',staleMinutes:'Alerta de base desatualizada (min)',waitMinutes:'Limite de espera no pátio (min)',yardMinutes:'Espera prevista (min)',unloadMinutes:'Descarga prevista (min)',checkMinutes:'Conferência prevista (min)',prepareMinutes:'Preparação prevista (min)',driveMinutes:'Deslocamento previsto (min)',deadlineHorizon:'Horizonte de prazos (dias)',snapshotTime:'Horário do retrato diário',summaryTime:'Horário do resumo',tvSeconds:'Duração de cada tela da TV (s)',overdue:'Peso · documento vencido',today:'Peso · vence hoje',tomorrow:'Peso · vence amanhã',appointment:'Peso · agendamento próximo',risk:'Peso · risco de atraso',day2:'Peso · vence em dois dias',wait:'Peso · espera excedida',occurrence:'Peso · ocorrência crítica'};
function Settings(){const q=useRead('settings');return <><Head title="Configuração da torre"/><Result q={q}>{d=><section className="panel ssa-block"><WriteForm path="settings" method="PATCH" prepare={v=>{const body:any={};for(const k of Object.keys(labels))body[k]=k.endsWith('Time')?v[k]:Number(v[k]);body.alerts=!!v.alerts;body.alertRoles=Object.keys(roleNames).filter(k=>v['recipient-'+k]);return body;}}>{Object.entries(labels).map(([k,l])=><Field label={l} key={k}>{['apisulMinutes','deadlineHorizon'].includes(k)?<select name={k} defaultValue={d[k]}>{(k==='apisulMinutes'?[5,10,15,30,60]:[7,15,30]).map(n=><option key={n}>{n}</option>)}</select>:<input name={k} type={k.endsWith('Time')?'time':'number'} min={k==='tvSeconds'?5:0} max={k==='tvSeconds'?120:undefined} step={k.endsWith('Time')?60:1} required defaultValue={d[k]}/>}</Field>)}<fieldset><legend>Notificações</legend><label><input type="checkbox" name="alerts" defaultChecked={d.alerts}/> Ativar alertas</label>{['ADMIN','SUPERVISOR','CHECKER','OPERATOR','DISTRIBUTION','SCHEDULER','VIEWER'].map(k=><label key={k}><input name={'recipient-'+k} type="checkbox" defaultChecked={d.alertRoles.includes(k)}/>{roleNames[k]}</label>)}</fieldset></WriteForm></section>}</Result></>;}
export function Tower(){
 const {user}=usePortal(),allowed=user.branch.code==='SSA'&&can(user,'operational');const liveUnavailable=useLive(allowed);
 if(!allowed)return <h1>Acesso restrito à operação de Salvador</h1>;
 return <div className="ssa">{liveUnavailable&&<p className="notice" role="status">Atualização em tempo real indisponível. As consultas continuam em intervalos regulares.</p>}<Routes><Route index element={<Navigate to="dashboard" replace/>}/><Route path="dashboard" element={<ControlDashboard/>}/><Route path="torre" element={<Trips/>}/><Route path="tratamentos" element={<PriorityBoard/>}/><Route path="viagens/:trip" element={<TripPage/>}/><Route path="distribuicao" element={<Distribution/>}/><Route path="calamo" element={<CustomerWorkspace/>}/><Route path="produtividade" element={<Productivity/>}/><Route path="saude" element={['ADMIN','SUPERADMIN'].includes(user.role)?<SystemHealth/>:<h1>Acesso restrito</h1>}/><Route path="integracoes" element={['ADMIN','SUPERADMIN'].includes(user.role)?<ApisulIntegration/>:<h1>Acesso restrito</h1>}/><Route path="descargas" element={<Yard/>}/><Route path="docas" element={<Yard docksOnly/>}/><Route path="nao-embarcados" element={<UnshippedPanel/>}/><Route path="transferencias" element={<Trips transfer/>}/>{['armazem','prioridades','documentos','ocorrencias'].map(v=><Route path={v} key={v} element={<Documents view={v}/>}/>)}<Route path="documentos/:id" element={<DocumentDetail/>}/><Route path="agendamentos" element={<AppointmentCalendar/>}/><Route path="apisul" element={<Tracking/>}/><Route path="relatorios" element={<Reports/>}/><Route path="importacoes" element={can(user,'operational','import')?<Imports/>:<h1>Acesso restrito</h1>}/><Route path="historico" element={<HistoryPage/>}/><Route path="resumo" element={<Dashboard mode="resumo"/>}/><Route path="tv" element={<TV/>}/><Route path="configuracoes" element={['ADMIN','SUPERADMIN'].includes(user.role)?<><Settings/><TVSettings/><AlertSettings/><CustomerPriorityRules/><SummarySchedule/></>:<h1>Acesso restrito</h1>}/><Route path="*" element={<Link to="/operacional/dashboard">Voltar ao dashboard operacional</Link>}/></Routes></div>;
}
export {TV};


