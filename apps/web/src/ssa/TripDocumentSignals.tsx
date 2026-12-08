import './trip-document-signals.css';
import {CalendarCheck, Flag, TriangleAlert, type LucideIcon} from 'lucide-react';
import {number} from '../api';
import type {Row} from './common';

const signals: {count:string; label:string; title:string; icon:LucideIcon; filter:Record<string,string>}[] = [
  {count:'criticalDocs', label:'Prioritários', title:'Documentos prioritários (P0 e P1)', icon:Flag, filter:{measureFilter:'critical'}},
  {count:'appointments', label:'Com agendamento', title:'Documentos com agendamento confirmado', icon:CalendarCheck, filter:{measureFilter:'scheduled'}},
  {count:'occurrenceDocs', label:'Com ocorrência', title:'Documentos com última ocorrência informada', icon:TriangleAlert, filter:{documentFilter:'occurrence'}},
];

export type SignalGroup = 'priority'|'activity';

export function TripDocumentSignals({row,open,group}:{row:Row;group?:SignalGroup;open:(title:string,filter:Record<string,string>)=>void}){
  const visible = signals.filter(signal => row[signal.count] > 0 && (!group || group === (signal.count === 'criticalDocs' ? 'priority' : 'activity')));
  if (!visible.length) return null;
  return <span className="trip-document-signals">{visible.map(({count,label,title,icon:Icon,filter}) =>
    <button type="button" key={count} data-signal={count} aria-haspopup="dialog" title={title}
      onClick={()=>open(title,filter)}>
      <Icon size={15} aria-hidden="true"/><span>{label}</span>{' '}<b>{number(row[count])}</b>
    </button>
  )}</span>;
}
