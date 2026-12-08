import {useEffect,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {BarChart3,ChartNoAxesCombined} from 'lucide-react';
import {number} from '../api';
import type {TVDatum,TVHistory} from './tv-types';

const stageColors:Record<string,string>={
 waiting:'var(--tv-waiting)', unloading:'var(--tv-unloading)', transfer:'var(--tv-transfer)',
 distribution:'var(--tv-scheduled)',
};
function barColor(key:string){
 if(key==='overdue'||key==='Vencidos')return 'var(--tv-critical)';
 if(key==='today'||key==='Hoje')return '#7c111e';
 if(key==='tomorrow'||key==='Amanhã')return 'var(--tv-scheduled)';
 return 'var(--tv-brand)';
}

export function TVEmpty({children='Sem registros elegíveis na base atual.'}:{children?:ReactNode}){
 return <div className="tv-empty"><ChartNoAxesCombined aria-hidden="true"/><p>{children}</p></div>;
}
export function TVChartBox({title,detail,children,className=''}:{title:string;detail?:string;children:ReactNode;className?:string}){
 return <section className={'tv-chart-box '+className} aria-label={title}><div className="tv-chart-heading"><h3>{title}</h3>{detail&&<span>{detail}</span>}</div>{children}</section>;
}
export function TVDonut({rows,totalLabel='viagens'}:{rows:TVDatum[];totalLabel?:string}){
 const total=rows.reduce((n,r)=>n+r.value,0),circumference=2*Math.PI*76;let offset=0;
 return total>0?<div className="tv-donut-layout"><div className="tv-donut"><svg viewBox="0 0 200 200" role="img" aria-label={rows.map(r=>r.label+': '+number(r.value)).join('; ')}><circle className="tv-donut-track" cx="100" cy="100" r="76" fill="none" strokeWidth="19"/>{rows.filter(r=>r.value>0).map(r=>{const length=r.value/total*circumference,start=offset;offset+=length;return <circle key={r.key} className="tv-donut-segment" cx="100" cy="100" r="76" fill="none" stroke={stageColors[r.key]||'var(--tv-brand)'} strokeWidth="19" strokeDasharray={`${length} ${circumference-length}`} strokeDashoffset={-start} transform="rotate(-90 100 100)"/>;})}</svg><div className="tv-donut-total"><strong>{number(total)}</strong><span>{totalLabel}</span></div></div><div className="tv-legend">{rows.map(r=><div key={r.key}><i style={{background:stageColors[r.key]||'var(--tv-brand)'}}/><span>{r.label}</span><strong>{number(r.value)}</strong></div>)}</div></div>:<TVEmpty/>;
}
export function TVBars({rows,unit='documentos'}:{rows:TVDatum[];unit?:string}){
 const maximum=Math.max(1,...rows.map(r=>r.value));
 return rows.some(r=>r.value>0)?<div className="tv-bars" role="img" aria-label={rows.map(r=>r.label+': '+number(r.value)+' '+unit).join('; ')}><div className="tv-bar-scale"><span>{number(maximum)}</span><span>0</span></div><div className="tv-bar-columns">{rows.map((r,i)=><div className={'tv-bar-column'+(r.label==='Amanhã'?' is-tomorrow':'')} key={r.key} style={{'--bar-share':100*r.value/maximum+'%','--bar-color':barColor(r.key),'--bar-delay':Math.min(i*35,300)+'ms'} as CSSProperties}><div className="tv-bar-track"><div className="tv-bar-fill" style={{height:'var(--bar-share)'}}/><strong>{number(r.value)}</strong></div><span className="tv-bar-label"><span>{r.label}</span></span></div>)}</div></div>:<TVEmpty>{rows.length?'Nenhum '+unit+' nesta consulta.':'Sem dados disponíveis para este gráfico.'}</TVEmpty>;
}
export function TVTrend({rows,field='documents',label='documentos'}:{rows:TVHistory[];field?:'documents'|'volumes'|'overdue';label?:string}){
 const plot=useRef<SVGSVGElement>(null),[size,setSize]=useState({width:700,height:220});
 const available=rows.filter(r=>r[field]!=null).length;
 useEffect(()=>{const el=plot.current;if(!el)return;const observer=new ResizeObserver(([entry])=>{const {width,height}=entry.contentRect;if(width>0&&height>0)setSize({width,height});});observer.observe(el);return()=>observer.disconnect();},[available]);
 const known=rows.filter(r=>r[field]!=null);
 if(known.length<2)return <TVEmpty>O gráfico será exibido quando houver pelo menos dois retratos diários válidos.</TVEmpty>;
 const maximum=Math.max(1,...known.map(r=>r[field]!)),{width,height}=size;
 const distanceView=!!document.fullscreenElement&&window.innerWidth>1100;
 const fontSize=distanceView?Math.max(15,Math.min(window.innerWidth*.01,width/22,height/5)):Math.max(11,Math.min(22,width/55,height/7));
 const formatter=new Intl.NumberFormat('pt-BR',{notation:'compact',maximumFractionDigits:1});
 const levels=height<fontSize*5||maximum<=1?[0,1]:[0,.5,1];
 const ticks=levels.map(level=>({value:level*maximum,label:formatter.format(level*maximum)}));
 const left=Math.ceil(fontSize*(1+Math.max(...ticks.map(tick=>tick.label.length))*.68));
 const right=width-fontSize*1.8,top=fontSize,bottom=height-fontSize*2.1;
 const x=(i:number)=>left+i*(right-left)/(rows.length-1);
 const y=(value:number)=>bottom-value/maximum*(bottom-top);
 const dateCount=Math.min(rows.length,6,Math.max(2,1+Math.floor((right-left)/(fontSize*4.3))));
 const dateTicks=new Set(Array.from({length:dateCount},(_,i)=>Math.round(i*(rows.length-1)/(dateCount-1))));
 const paths:string[]=[];let current='';
 rows.forEach((r,i)=>{if(r[field]==null){if(current)paths.push(current);current='';return;}if(i>0&&Date.parse(r.day)-Date.parse(rows[i-1].day)!==86400000){if(current)paths.push(current);current='';}current+=(current?' L ':'M ')+x(i)+' '+y(r[field]!);});if(current)paths.push(current);
 return <div className="tv-trend"><div className="tv-trend-caption"><BarChart3 size={18} aria-hidden="true"/><span>{known.length} dias observados</span><strong>{number(known.at(-1)![field]!)} <small>{label} no último retrato</small></strong></div><svg ref={plot} viewBox={`0 0 ${width} ${height}`} style={{fontSize}} role="img" aria-label={known.map(r=>r.day+': '+number(r[field]!)+' '+label).join('; ')}>{ticks.map(tick=><g key={tick.value}><line x1={left} x2={right} y1={y(tick.value)} y2={y(tick.value)} className="tv-chart-gridline"/><text x={left-fontSize*.6} y={y(tick.value)} dominantBaseline="middle" textAnchor="end">{tick.label}</text></g>)}{paths.map((path,i)=><path className="tv-trend-line" key={i} d={path} fill="none" stroke="var(--tv-brand)" strokeWidth="3" pathLength="1"/>)}{rows.map((r,i)=><g key={r.day}>{r[field]!=null&&<circle cx={x(i)} cy={y(r[field]!)} r="4" fill="var(--tv-brand)"/>}{dateTicks.has(i)&&<text x={x(i)} y={height-fontSize*.35} textAnchor="middle">{r.day.slice(8,10)+'/'+r.day.slice(5,7)}</text>}</g>)}</svg><p className="tv-chart-note">Retratos registrados · lacunas não representam zero.</p></div>;
}
