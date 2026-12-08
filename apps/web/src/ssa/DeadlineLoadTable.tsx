import {number} from '../api';
import {dayLabel, type Row} from './common';
import './deadline-load.css';

type DeadlineLoad = {date: string; docs: number; volumes: number};

export function deadlineLoad(row: Row, date: string): DeadlineLoad {
  const source = row.byDate?.[date];
  return {date, docs: Number(source?.docs || 0), volumes: Number(source?.volumes || 0)};
}

export function DeadlineLoadTable({loads, label, onOpen}: {
  loads: DeadlineLoad[];
  label: string;
  onOpen: (date: string) => void;
}) {
  if (!loads.length) return <p className="deadline-load-empty">Nenhuma carga com vencimento nas datas exibidas.</p>;
  return <table className="deadline-load" aria-label={label}>
    <thead><tr><th scope="col">Vencimento</th><th scope="col">Documentos</th><th scope="col">Volumes</th></tr></thead>
    <tbody>{loads.map(({date, docs, volumes}) => <tr key={date}>
      <th scope="row"><time dateTime={date}>{dayLabel(date)}</time></th>
      <td>{docs > 0 ? <button type="button" className="text-button" aria-haspopup="dialog"
        aria-label={`${number(docs)} documentos com vencimento em ${dayLabel(date)}`} onClick={() => onOpen(date)}>{number(docs)}</button> : number(docs)}</td>
      <td>{number(volumes)}</td>
    </tr>)}</tbody>
  </table>;
}
