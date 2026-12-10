import { lazy } from 'react';
import { NavLink, Route, Routes } from 'react-router-dom';
import { usePortal } from '../App';
import { can } from '../api';
import { root } from './common';
import './appointment-calendar.css';

const Calendar = lazy(() => import('./AppointmentCalendar').then(m => ({ default: m.AppointmentCalendar })));
const Queue = lazy(() => import('./SchedulingQueue').then(m => ({ default: m.SchedulingQueue })));
const Clients = lazy(() => import('./SchedulingClients').then(m => ({ default: m.SchedulingClients })));
const Imports = lazy(() => import('./SchedulingImports').then(m => ({ default: m.SchedulingImports })));
const Rules = lazy(() => import('./SchedulingRules').then(m => ({ default: m.SchedulingRules })));
const Audit = lazy(() => import('./SchedulingAudit').then(m => ({ default: m.SchedulingAudit })));

export function SchedulingCenter() {
  const { user } = usePortal();
  const sections = [
    { path: '', label: 'Calendário', screen: <Calendar /> },
    { path: 'documentos', label: 'Documentos e tratativas', screen: <Queue /> },
    { path: 'clientes', label: 'Clientes agendados', screen: <Clients /> },
    { path: 'usuarios', label: 'Usuários da origem', screen: <Rules /> },
    ...(can(user, 'operational', 'approve') ? [
      { path: 'auditoria', label: 'Histórico', screen: <Audit /> },
    ] : []),
    ...(can(user, 'operational', 'import') ? [
      { path: 'importacoes', label: 'Importações', screen: <Imports /> },
    ] : []),
  ];
  return <>
    <nav aria-label="Central de agendamentos" className="scheduling-sections">
      {sections.map(section => <NavLink key={section.path} end to={root + 'agendamentos' + (section.path && '/' + section.path)}>
        {section.label}
      </NavLink>)}
    </nav>
    <Routes>
      {sections.map(section => section.path
        ? <Route key={section.path} path={section.path} element={section.screen} />
        : <Route key="calendar" index element={section.screen} />)}
      <Route path="*" element={<p role="alert">Área de agendamento indisponível para este acesso.</p>} />
    </Routes>
  </>;
}
