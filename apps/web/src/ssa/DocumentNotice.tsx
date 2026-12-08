import { CalendarCheck, TriangleAlert } from 'lucide-react';
import { stamp, type Row } from './common';
import './document-notice.css';

export function documentNoticeKind(params: URLSearchParams) {
  if (params.get('documentFilter') === 'occurrence') return 'occurrence';
  if (params.get('measureFilter') === 'scheduled') return 'scheduled';
}

export function DocumentNotice({kind, row}: {kind:'occurrence'|'scheduled'; row:Row}) {
  const scheduled = kind === 'scheduled';
  const Icon = scheduled ? CalendarCheck : TriangleAlert;
  return <span className={'document-notice '+kind}>
    <Icon size={18} aria-hidden="true"/>
    <span><strong>{scheduled ? 'Agendamento confirmado' : 'Última ocorrência informada'}</strong>
      <span>{scheduled ? stamp(row.scheduled) : row.occurrence}</span>
    </span>
  </span>;
}
