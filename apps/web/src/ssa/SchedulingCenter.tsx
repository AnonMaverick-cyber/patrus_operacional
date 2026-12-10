import { lazy } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router-dom';
import { usePortal } from '../App';
import { can } from '../api';
import { root } from './common';
import './appointment-calendar.css';

const Automation = lazy(() => import('./SchedulingAutomation').then(m => ({ default: m.SchedulingAutomation })));
const Quality = lazy(() => import('./SchedulingQuality').then(m => ({ default: m.SchedulingQuality })));
const Bulk = lazy(() => import('./SchedulingBulk').then(m => ({ default: m.SchedulingBulk })));
const Status = lazy(() => import('./SchedulingStatus').then(m => ({ default: m.SchedulingStatus })));
const Reports = lazy(() => import('./SchedulingReports').then(m => ({ default: m.SchedulingReports })));
const Calendar = lazy(() => import('./AppointmentCalendar').then(m => ({ default: m.AppointmentCalendar })));
const Queue = lazy(() => import('./SchedulingQueue').then(m => ({ default: m.SchedulingQueue })));
const Clients = lazy(() => import('./SchedulingClients').then(m => ({ default: m.SchedulingClients })));
const Imports = lazy(() => import('./SchedulingImports').then(m => ({ default: m.SchedulingImports })));
const Rules = lazy(() => import('./SchedulingRules').then(m => ({ default: m.SchedulingRules })));
const Audit = lazy(() => import('./SchedulingAudit').then(m => ({ default: m.SchedulingAudit })));

export function SchedulingCenter() {
  const { user } = usePortal();
  const sections = [
    { path: 'visao-geral', label: 'Visão geral', screen: <Reports /> },
    { path: 'documentos', label: 'Documentos e tratativas', screen: <Queue /> },
    { path: 'calendario', label: 'Calendário', screen: <Calendar /> },
    { path: 'clientes', label: 'Clientes agendados', screen: <Clients /> },
    { path: 'usuarios', label: 'Usuários da origem', screen: <Rules /> },
    { path: 'qualidade', label: 'Qualidade dos dados', screen: <Quality /> },
    { path: 'automacoes', label: 'Alertas e automações', screen: <Automation /> },
    ...(can(user,'settings','edit') ? [
      { path: 'status', label: 'Configurar status', screen: <Status /> },
    ] : []),
    ...(can(user, 'operational', 'approve') ? [
      ...(can(user,'operational','treat') ? [{ path:'acoes', label:'Ações em lote', screen:<Bulk/> }] : []),
      { path: 'auditoria', label: 'Histórico', screen: <Audit /> },
    ] : []),
    ...(can(user, 'operational', 'import') ? [
      { path: 'importacoes', label: 'Importações', screen: <Imports /> },
    ] : []),
  ];
  return <>
    <nav aria-label="Central de agendamentos" className="scheduling-sections">
      {sections.map(section => <NavLink key={section.path} end to={root + 'agendamento' + (section.path && '/' + section.path)}>
        {section.label}
      </NavLink>)}
    </nav>
    <Routes>
      <Route index element={<Navigate replace to="documentos"/>}/>
      {sections.map(section => <Route key={section.path} path={section.path} element={section.screen} />)}
      <Route path="*" element={<p role="alert">Área de agendamento indisponível para este acesso.</p>} />
    </Routes>
  </>;
}
