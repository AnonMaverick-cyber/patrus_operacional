import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, MapPin, Truck } from 'lucide-react';
import { root, stamp, type Row } from './common';
import './offline-tracking-map.css';

type Position={row:Row;latitude:number;longitude:number;key:string};
const scopes:Record<string,string>={destination:'destino final',next_stop:'próxima parada',unknown:'destino a confirmar'};
function position(row:Row):Position|null {
  const latitude=row.latitude??row.extra?.latitude,longitude=row.longitude??row.extra?.longitude;
  if(typeof latitude!=='number'||typeof longitude!=='number'||!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)return null;
  return {row,latitude,longitude,key:String(row.id||row.trip)};
}
export function OfflineTrackingMap({rows,source,capturedAt}:{rows:Row[];source?:string;capturedAt?:string}) {
  const points=rows.map(position).filter((p):p is Position=>p!==null),[selected,setSelected]=useState('');
  const current=points.find(p=>p.key===selected)||points[0];
  if(!points.length)return <div className="ct-map-empty"><MapPin size={30}/><strong>{rows.length?'Coordenadas GPS indisponíveis':'Aguardando viagens'}</strong><span>Nenhuma posição com latitude e longitude válidas nesta consulta.</span><small>Última captura {stamp(capturedAt)}</small></div>;
  const lons=points.map(p=>p.longitude),lats=points.map(p=>p.latitude);
  const spanX=Math.max(.02,Math.max(...lons)-Math.min(...lons)),spanY=Math.max(.02,Math.max(...lats)-Math.min(...lats));
  const centerX=(Math.max(...lons)+Math.min(...lons))/2,centerY=(Math.max(...lats)+Math.min(...lats))/2;
  const west=Math.max(-180,centerX-spanX*.65),east=Math.min(180,centerX+spanX*.65);
  const south=Math.max(-90,centerY-spanY*.65),north=Math.min(90,centerY+spanY*.65);
  const x=(lon:number)=>51+(lon-west)/(east-west)*338,y=(lat:number)=>18+(north-lat)/(north-south)*234;
  const chosen=current.row,stale=chosen.gpsStale!==false;
  return <div className="offline-tracking-map">
    <div className="offline-map-controls">
      <label className="offline-map-choice">Veículo com GPS
        <select value={current.key} onChange={e=>setSelected(e.target.value)}>{points.map(p=><option key={p.key} value={p.key}>{p.row.tractor||'Placa não informada'} · {p.row.trip}</option>)}</select>
      </label>
      <span className="offline-map-count">{points.length} {points.length===1?'posição':'posições'}</span>
    </div>
    <svg viewBox="0 0 440 290" className="offline-map-svg" aria-label="Posições GPS em grade de latitude e longitude, sem base cartográfica">
      <rect x="51" y="18" width="338" height="234" className="offline-map-ground"/>
      {[0,1,2,3,4].map(i=>{
        const lon=west+(east-west)*i/4,lat=south+(north-south)*i/4;
        return <g key={i}><line x1={x(lon)} x2={x(lon)} y1="18" y2="252" className="offline-map-grid"/><line x1="51" x2="389" y1={y(lat)} y2={y(lat)} className="offline-map-grid"/><text x={x(lon)} y="271" textAnchor="middle">{lon.toFixed(2)}°</text><text x="44" y={y(lat)+4} textAnchor="end">{lat.toFixed(2)}°</text></g>;
      })}
      {points.map(p=><g key={p.key} className={'offline-map-point '+(p.row.gpsStale===false?'fresh':'stale')+(current.key===p.key?' selected':'')} transform={`translate(${x(p.longitude)} ${y(p.latitude)})`} role="button" tabIndex={0} aria-pressed={current.key===p.key} aria-label={`Selecionar ${p.row.tractor||p.row.trip}`} onClick={()=>setSelected(p.key)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();setSelected(p.key);}}}><title>{p.row.tractor||p.row.trip} · {stamp(p.row.observedAt)}</title><circle r={current.key===p.key?13:10}/><path d="M-6-4h8v7h-8zm8 2h3l2 2v3H2M-3 3v1m7-1v1"/></g>)}
    </svg>
    <div className="offline-map-detail">
      <div className="offline-map-vehicle"><Truck size={16} aria-hidden="true"/><strong>{chosen.tractor||'Placa não informada'}</strong></div>
      <p className="offline-map-location">{chosen.location||'Localização não informada'}</p>
      <dl className="offline-map-timing">
        <div><dt>Último GPS</dt><dd>{stamp(chosen.observedAt)}</dd></div>
        <div><dt>Previsão</dt><dd>{chosen.eta?stamp(chosen.eta):'Indisponível'}{chosen.eta&&<small>{scopes[chosen.etaScope]||scopes.unknown}</small>}</dd></div>
      </dl>
      {stale&&<p className="offline-map-warning"><AlertTriangle size={13} aria-hidden="true"/>Posição sem atualização recente</p>}
      <details className="offline-map-technical">
        <summary>Detalhes do GPS</summary>
        <dl>
          <div><dt>Latitude / longitude</dt><dd>{current.latitude.toFixed(5)}° / {current.longitude.toFixed(5)}°</dd></div>
          <div><dt>Fonte</dt><dd>{chosen.gpsSource||source||'Captura de rastreamento'}</dd></div>
          {chosen.gpsPlate&&<div><dt>Placa consultada</dt><dd>{chosen.gpsPlate}</dd></div>}
          <div><dt>Captura recebida em</dt><dd>{stamp(capturedAt)}</dd></div>
        </dl>
        {chosen.gpsStatus&&chosen.gpsStatus!=='ok'&&<p>Última posição válida preservada.</p>}
        <p>Grade de coordenadas das posições válidas nesta consulta.</p>
      </details>
      <Link to={chosen.linkedTrip?root+'viagens/'+encodeURIComponent(chosen.linkedTrip):root+'apisul?q='+encodeURIComponent(chosen.trip)}>{chosen.linkedTrip?'Ver viagem conciliada':'Ver posição e conciliação'}<ArrowRight size={14} aria-hidden="true"/></Link>
    </div>
  </div>;
}
