import {number} from '../api';
import {stamp,type Row} from './common';

export function UnloadingProgress({row}:{row:Row}){
 const benner=row.bennerProgress;
 const local=!benner?.initial&&Number(row.expected)>0&&!!row.localUpdatedAt;
 if(!local&&!benner?.initial)return null;
 const initial=Number(local?row.expected:benner.initial),confirmed=Number(local?row.confirmed:benner.conciliated);
 const remaining=Math.max(0,initial-confirmed);
 const percent=Math.min(100,Math.round(100*confirmed/initial));
 const source=local?'Conferência física':'Estimativa Benner';
 const text=`${source} · ${number(initial)} iniciais · ${number(confirmed)} ${local?'confirmados':'conciliados'} · ${number(remaining)} restantes · ${stamp(local?row.localUpdatedAt:benner.reference_at)}`;
 return <div className="tower-progress" title={text}><progress aria-label={text} max={100} value={percent}/><small>{percent}% · {number(remaining)} restantes</small></div>;
}
