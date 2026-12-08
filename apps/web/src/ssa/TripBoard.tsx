import {ArrowRight, ArrowUpRight, Truck} from 'lucide-react';
import {number} from '../api';
import {ArrivalCell} from './TowerVisuals';
import type {Row} from './common';
import './trip-board.css';

type Props = {
  rows: Row[];
  statuses: Row[];
  openTrip: (trip: string) => void;
  openDocs: (row: Row) => void;
};

export function TripBoard({rows, statuses, openTrip, openDocs}: Props) {
  const lanes = new Map<string, Row[]>();
  for (const row of rows) {
    const key = row.statusKey || row.status || '';
    const lane = lanes.get(key);
    if (lane) lane.push(row);
    else lanes.set(key, [row]);
  }
  const order = new Set([...statuses.map(status => status.key), ...lanes.keys()]);
  if (!rows.length) return <p className="op-empty">Nenhuma viagem corresponde aos filtros da consulta.</p>;
  return <div className="trip-board">
    {[...order].map(key => {
      const trips = lanes.get(key);
      if (!trips) return null;
      const label = trips[0].status || statuses.find(status => status.key === key)?.label || 'Sem status';
      return <section key={key} className="trip-lane" aria-label={label}>
        <header><span aria-hidden="true" style={{backgroundColor: trips[0].statusColor}}/><h3>{label}</h3><b title="Viagens nesta página">{number(trips.length)}</b></header>
        <ul>{trips.map(row => <li key={row.trip} className="trip-ticket">
          <button className="trip-ticket-id" type="button" onClick={() => openTrip(row.trip)} aria-label={'Abrir viagem '+row.trip}>
            <span>{row.trip}</span><ArrowUpRight size={16} aria-hidden="true"/>
          </button>
          <div className="trip-ticket-route">
            {row.origin && row.destination ? <>{row.origin}<ArrowRight size={13} aria-label="para"/>{row.destination}</> : row.line || row.origin || row.destination || 'Rota não informada'}
          </div>
          <div className="trip-ticket-driver"><Truck size={14} aria-hidden="true"/><span>{[row.driver,row.tractor].filter(Boolean).join(' · ') || 'Veículo e motorista não informados'}</span></div>
          <div className="trip-ticket-arrival"><span>Chegada</span><ArrivalCell row={row}/></div>
          <footer><button type="button" disabled={!row.docs} onClick={() => openDocs(row)}>{number(row.docs ?? 0)} documentos</button>
          {row.priority && <span className={'ct-priority '+row.priority}>{row.priority}</span>}</footer>
        </li>)}</ul>
      </section>;
    })}
  </div>;
}
