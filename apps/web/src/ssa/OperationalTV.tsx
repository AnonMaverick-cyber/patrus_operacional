import {useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {ChevronLeft,ChevronRight,LogOut,Maximize,Pause,Play,RadioTower} from 'lucide-react';
import {Button,useFeedback} from '../ui';
import {number} from '../api';
import {Result,root,stamp,useRead} from './common';
import './operational-tv.css';

type TVRow={label:string;value:string|number;unit?:string};
type TVSection={id?:string;title:string;scope?:string;rows:TVRow[]};
type TVPayload={day:string;referenceAt?:string;updatedAt?:string;lastSync?:string;stale:boolean;seconds:number;metrics:{key:string;label:string;value:number;unit:string}[];sections:TVSection[]};

export function TV({onLogout}:{onLogout?:()=>void}){
 const q=useRead<TVPayload>('tv',true,10000),ref=useRef<HTMLDivElement>(null),{toast}=useFeedback();
 const [clock,tick]=useState(new Date()),[index,setIndex]=useState(0),[paused,setPaused]=useState(false);
 const seconds=Math.min(120,Math.max(5,q.data?.seconds||15));
 useEffect(()=>{const timer=setInterval(()=>tick(new Date()),1000);return()=>clearInterval(timer);},[]);
 useEffect(()=>{if(paused)return;const timer=setInterval(()=>setIndex(n=>n+1),seconds*1000);return()=>clearInterval(timer);},[seconds,paused]);
 const fullscreen=()=>{const promise=document.fullscreenElement?document.exitFullscreen():ref.current?.requestFullscreen();void promise?.catch(()=>toast('O navegador não permitiu tela cheia.',true));};
 const hour=Number(clock.toLocaleTimeString('en-GB',{timeZone:'America/Bahia',hour:'2-digit',hour12:false}));
 const band=hour<6?'Madrugada':hour<12?'Manhã':hour<18?'Tarde':'Noite';
 return <div className="operational-tv" ref={ref}>
  <header className="operational-tv-header"><div className="operational-tv-brand"><img src="/patrus-logo.png" alt="Patrus Transportes"/><div><h1>Torre de Controle · SSA</h1><span>Salvador · Portal Operacional</span></div></div><div className="operational-tv-clock"><time>{clock.toLocaleTimeString('pt-BR',{timeZone:'America/Bahia'})}</time><span>{clock.toLocaleDateString('pt-BR',{timeZone:'America/Bahia'})} · {band}</span></div><div className="operational-tv-controls"><Button variant="secondary" onClick={fullscreen}><Maximize size={18}/>Tela cheia</Button>{onLogout?<Button variant="secondary" onClick={onLogout}><LogOut size={18}/>Sair</Button>:<Link className="btn secondary" to={root+'dashboard'}>Voltar ao portal</Link>}</div></header>
  <Result q={q}>{(d:TVPayload)=>{const sections=d.sections||[],active=index%Math.max(1,sections.length),section=sections[active];return <>
   <div className={'operational-tv-sources'+(d.stale?' is-stale':'')}><RadioTower size={18}/><span>Benner · referência <strong>{stamp(d.referenceAt)}</strong></span><span>Apisul · última captura <strong>{stamp(d.lastSync)}</strong></span><span>Painel consultado <strong>{new Date(q.dataUpdatedAt).toLocaleTimeString('pt-BR',{timeZone:'America/Bahia'})}</strong></span>{d.stale&&<b>Base operacional desatualizada</b>}</div>
   <div className="operational-tv-kpis">{d.metrics.map(m=><article key={m.key}><span>{m.label}</span><strong>{number(m.value)}</strong><small>{m.unit}</small></article>)}</div>
   {section&&<section className="operational-tv-panel" aria-label={section.title}><div className="operational-tv-panel-title"><div><span className="operational-tv-counter">Painel {active+1} de {sections.length}</span><h2>{section.title}</h2><p>{section.scope}</p></div><span className="operational-tv-rotation">{paused?'Rotação pausada':seconds+' segundos por tela'}</span></div>
    {section.rows.length?<div className={'operational-tv-rows'+(section.rows.length<=5?' is-compact':'')}>{section.rows.map((row,i)=><article key={row.label+i}><span>{row.label}</span><strong>{typeof row.value==='number'?number(row.value):row.value}</strong>{row.unit&&<small>{row.unit}</small>}</article>)}</div>:<p className="operational-tv-empty">Sem registros elegíveis na base atual.</p>}
   </section>}
   <footer className="operational-tv-footer"><div className="operational-tv-playback"><button aria-label="Painel anterior" onClick={()=>setIndex(n=>(n+Math.max(1,sections.length)-1)%Math.max(1,sections.length))}><ChevronLeft size={22}/></button><button aria-label={paused?'Retomar rotação':'Pausar rotação'} aria-pressed={paused} onClick={()=>setPaused(v=>!v)}>{paused?<Play size={19}/>:<Pause size={19}/>}</button><button aria-label="Próximo painel" onClick={()=>setIndex(n=>n+1)}><ChevronRight size={22}/></button></div><nav aria-label="Painéis de TV">{sections.map((s,i)=><button key={s.id||s.title} aria-current={active===i?'page':undefined} onClick={()=>setIndex(i)}>{s.title}</button>)}</nav><small>Duração definida pela administração · horário de Salvador</small></footer>
  </>;}}</Result>
 </div>;
}
