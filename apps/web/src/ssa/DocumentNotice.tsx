import { TriangleAlert } from 'lucide-react';
import { type Row } from './common';
import './document-notice.css';

export function documentNoticeKind(params: URLSearchParams) {
  if (params.get('documentFilter') === 'occurrence') return 'occurrence';
}

export function DocumentNotice({kind, row}: {kind:'occurrence'; row:Row}) {
  return <span className={'document-notice '+kind}>
    <TriangleAlert size={18} aria-hidden="true"/>
    <span><strong>Última ocorrência informada</strong>
      <span>{row.occurrence}</span>
    </span>
  </span>;
}
