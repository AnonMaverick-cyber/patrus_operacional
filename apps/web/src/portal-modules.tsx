import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useMediaQuery } from './layout/useMediaQuery';
import { Select } from './ui';
import { ArrowRight, Boxes, Home, Settings, ShieldCheck, RadioTower, ChartNoAxesCombined, Plug } from 'lucide-react';
import { can, type User } from './api';
import './portal-modules.css';

type Page = [path: string, title: string, permission: string];
type Section = { label: string; pages: Page[] };
type PortalModule = { key: string; label: string; group:string; icon: typeof Home; sections: Section[] };
export const portalModules: PortalModule[] = [
  { key: 'home', label: 'Dashboard', group:'VISÃO GERAL',icon: Home, sections: [{ label: 'Visão geral', pages: [['/', 'Dashboard', ''],['/activities','Minhas atividades','dashboard'],['/notifications','Central de notificações','notifications']] }] },
  { key:'operational',label:'Operacional',group:'OPERACIONAL',icon:RadioTower,sections:[
    {label:'Visão geral',pages:[['/operacional/dashboard','Dashboard operacional','operational']]},
    {label:'Torre de controle',pages:[['/operacional/torre','Torre de controle','operational'],['/operacional/transferencias','Mercadorias em transferência','operational'],['/operacional/apisul','Rastreamento Apisul','operational']]},
    {label:'Pátio e armazém',pages:[['/operacional/descargas','Carretas e descargas','operational'],['/operacional/docas','Gestão de docas','operational'],['/operacional/armazem','Gestão de armazém','operational']]},
    {label:'Não Embarcados',pages:[['/operacional/nao-embarcados','Tratamento de Não Embarcados','operational']]},
    {label:'Distribuição',pages:[['/operacional/distribuicao','Entregas por motorista','operational']]},
    {label:'Documentos e prazos',pages:[['/operacional/documentos','Documentos logísticos','operational'],['/operacional/prioridades','Prazos e prioridades','operational'],['/operacional/tratamentos','Quadro de tratamentos','operational'],['/operacional/agendamentos','Agendamentos','operational'],['/operacional/ocorrencias','Ocorrências operacionais','operational'],['/operacional/calamo','Calamo / Boticário','operational']]},
  ]},
  { key: 'pallets', label: 'Gestão de Paletes', group:'EQUIPAMENTOS', icon: Boxes, sections: [
    { label: 'Visão geral', pages: [['/paletes','Visão geral','pallets']] },
    { label: 'Saídas e retornos', pages: [['/dispatches','Saída de paletes','dispatches'],['/returns','Retorno de paletes','returns'],['/pending','Pendências de motoristas','dispatches']] },
    { label: 'Transferências', pages: [['/transfers','Transferências e RPS','transfers'],['/transito','Em trânsito','transfers'],['/balances','Saldo por filial','transfers'],['/discrepancies','Divergências','transfers'],['/compensations','Compensações autorizadas','transfers']] },
    { label: 'Estoque', pages: [['/stock','Estoque físico e inventário','stock'],['/pallet-types','Tipos de paletes','pallet-types'],['/stock-actions','Movimentações e descarte','stock'],['/liability-adjustments','Baixas administrativas','stock']] },
    { label: 'Motoristas', pages: [['/drivers','Motoristas','drivers'],['/vehicles','Veículos','vehicles']] },
    { label: 'Paleteiras', pages: [['/jacks','Equipamentos','jacks'],['/maintenance','Manutenção','jacks']] },
    { label: 'Monitoramento Apisul', pages: [['/apisul','Viagens para Salvador','apisul']] },
    { label: 'Histórico', pages: [['/history','Histórico de movimentações','stock']] },
    { label: 'Gestão de pendências', pages: [['/pending-hub','Central de pendências','dashboard'],['/collections','Central de cobranças','collections']] },
    { label: 'Viagens e devoluções', pages: [['/viagens','Resumo de viagens','pallets'],['/viagens/mistas','Viagens mistas','dispatches'],['/viagens/retornos','Prestação de contas por viagem','returns'],['/viagens/transferencias','Viagens de transferência','transfers'],['/viagens/motoristas','Acompanhamento por motorista','dispatches'],['/viagens/historico','Histórico de viagens','pallets']] },
    { label: 'Importação de dados', pages: [['/imports','Importar planilhas','imports']] },
    { label: 'Relatórios', pages: [['/reports','Relatórios e exportação','reports']] },
  ]},
  {key:'intelligence',label:'Inteligência operacional',group:'INTELIGÊNCIA OPERACIONAL',icon:ChartNoAxesCombined,sections:[
    {label:'Desempenho',pages:[['/operacional/produtividade','Produtividade e indicadores','operational']]},
    {label:'Histórico e comunicação',pages:[['/operacional/historico','Histórico operacional','operational'],['/operacional/relatorios','Relatórios operacionais','operational'],['/operacional/resumo','Resumo Operacional Diário','operational'],['/operacional/tv','Painel de TV','operational']]},
  ]},
  {key:'integrations',label:'Integrações',group:'INTEGRAÇÕES',icon:Plug,sections:[
    {label:'Benner · arquivos',pages:[['/operacional/importacoes','Importação e atualização de bases','operational']]},
    {label:'Saúde do Sistema',pages:[['/operacional/saude','Saúde do Sistema','operational']]},
    {label:'Apisul',pages:[['/operacional/integracoes','Configuração Apisul','operational']]},
  ]},
  { key:'settings', label:'Configurações',group:'ADMINISTRAÇÃO', icon:Settings, sections:[{ label:'Sistema', pages:[['/settings','Configurações','settings'],['/operacional/configuracoes','Configuração da torre','operational']] }] },
  { key:'admin', label:'Administração',group:'ADMINISTRAÇÃO', icon:ShieldCheck, sections:[
    { label:'Usuários e permissões',pages:[['/users','Usuários e permissões','users']] },
    { label:'Filiais',pages:[['/branches','Filiais','branches']] },
    { label:'Registro de auditoria',pages:[['/audit','Registro de auditoria','audit']] },
  ]},
];
export function accessibleModules(user: User) {
  return portalModules.map(m => ({...m, sections:m.sections.map(s => ({...s, pages:s.pages.filter(([path,,permission]) => (!permission || can(user,permission)) && (path!=='/operacional/importacoes'||can(user,'operational','import')) && (!['/operacional/configuracoes','/operacional/integracoes','/operacional/saude'].includes(path)||['ADMIN','SUPERADMIN'].includes(user.role)))})).filter(s=>s.pages.length)})).filter(m=>m.sections.length);
}
export function ModuleNav({user}:{user:User}) {
  const {pathname:originalPath}=useLocation();
  const navigate=useNavigate();
  const compact=useMediaQuery('(max-width: 720px)');
  const pathname=originalPath.startsWith('/operacional/documentos/')?'/operacional/documentos':originalPath.startsWith('/operacional/viagens/')?'/operacional/torre':originalPath;
  const modules=accessibleModules(user);
  const active=modules.find(m=>m.sections.some(s=>s.pages.some(p=>p[0]===pathname)));
  if (!active || active.key==='home' || active.key==='operational') return null;
  const current=active.sections.find(s=>s.pages.some(p=>p[0]===pathname))!;
  if(compact)return <nav className="module-navigation module-jump" aria-label={'Navegação de '+active.label}>
    <label htmlFor="module-page"><active.icon size={16} aria-hidden="true"/>{active.label}</label>
    <Select id="module-page" value={pathname} onChange={event=>navigate(event.target.value)}>
      {active.sections.map(section=><optgroup key={section.label} label={section.label}>
        {section.pages.map(([path,title])=><option key={path} value={path}>{title}</option>)}
      </optgroup>)}
    </Select>
  </nav>;
  return <div className="module-navigation"><div className="module-caption"><active.icon size={18}/><strong>{active.label}</strong><span>· {user.branch.name} — {user.branch.code}</span></div>
    <nav aria-label={'Abas de '+active.label} className="module-tabs">{active.sections.map(s=><Link key={s.label} aria-current={s===current?'page':undefined} to={s.pages[0][0]}>{s.label}</Link>)}</nav>
    {current.pages.length>1 && <nav className="module-subnav" aria-label={'Opções de '+current.label}>{current.pages.filter(p=>p[1]!==current.label).map(p=><Link key={p[0]} aria-current={p[0]===pathname?'page':undefined} to={p[0]}>{p[1]}</Link>)}</nav>}</div>;
}
export function PortalHome({user}:{user:User}) {
  const modules=accessibleModules(user).filter(m=>m.key!=='home');
  return <><div className="page-heading"><div><span className="eyebrow">FILIAL {user.branch.code} · {user.branch.name}</span><h1>Portal Operacional</h1><p>Selecione uma área de trabalho.</p></div></div>
    <div className="portal-areas">{modules.map(m=><Link className="panel portal-area" key={m.key} to={m.sections[0].pages[0][0]}><m.icon size={25}/><div><h2>{m.label}</h2><p>{m.key==='operational'?'Torre de Controle Operacional · Patrus SSA.':m.key==='pallets'?'Viagens, prestações de contas e acompanhamento das devoluções.':m.key==='settings'?'Parâmetros operacionais e preferências do sistema.':'Cadastros corporativos, acessos e auditoria.'}</p></div><ArrowRight size={18}/></Link>)}</div>
    <nav className="module-subnav" aria-label="Acompanhamento pessoal">{can(user,'dashboard')&&<Link to="/activities">Minhas atividades</Link>}{can(user,'notifications')&&<Link to="/notifications">Central de notificações</Link>}</nav></>;
}

