import {useState} from 'react';
import {ArrowDown,ArrowUp,Monitor} from 'lucide-react';
import {save} from '../api';
import {Button} from '../ui';
import {Result,useRead,useWrite} from './common';

const panels:Record<string,string>={summary:'Resumo geral',tower:'Torre de controle',tracking:'Carretas em transferência',docks:'Docas e descargas',deadlines:'Vencimentos',priorities:'Fila de prioridades',productivity:'Produtividade de hoje'};
function Configuration({data}:{data:any}){
 const [order,setOrder]=useState<string[]>([...data.tvPanels.filter((k:string)=>Object.hasOwn(panels,k)),...Object.keys(panels).filter(k=>!data.tvPanels.includes(k))]);
 const [enabled,setEnabled]=useState<string[]>(data.tvPanels.filter((k:string)=>Object.hasOwn(panels,k))),{busy,run}=useWrite();
 const move=(i:number,delta:number)=>setOrder(old=>{const next=[...old];[next[i],next[i+delta]]=[next[i+delta],next[i]];return next;});
 return <form className="tv-settings" onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);const tvPanels=order.filter(k=>enabled.includes(k));if(!tvPanels.length)return;const tvPanelSeconds=Object.fromEntries(order.filter(k=>form.get(k)).map(k=>[k,Number(form.get(k))]));void run(()=>save('/ssa/settings',{tvPanels,tvPanelSeconds,tvHideEmpty:form.has('hideEmpty'),tvIncludeDistributed:form.has('includeDistributed')},'PATCH'),'Configuração da TV salva.');}}>
   <p>Escolha a sequência e o tempo de cada painel. O campo vazio usa a duração geral da TV.</p>
   <div className="tv-settings-list">{order.map((id,i)=><div className="tv-settings-row" key={id}><label><input type="checkbox" checked={enabled.includes(id)} onChange={e=>setEnabled(v=>e.target.checked?[...v,id]:v.filter(k=>k!==id))}/>{panels[id]}</label><label className="tv-settings-duration"><span>Segundos</span><input type="number" name={id} aria-label={'Duração de '+panels[id]} min={5} max={120} placeholder="Geral" defaultValue={data.tvPanelSeconds?.[id]??''}/></label><div><Button type="button" variant="secondary" disabled={i===0} aria-label={'Subir '+panels[id]} onClick={()=>move(i,-1)}><ArrowUp size={16}/></Button><Button type="button" variant="secondary" disabled={i===order.length-1} aria-label={'Descer '+panels[id]} onClick={()=>move(i,1)}><ArrowDown size={16}/></Button></div></div>)}</div>
   <label><input type="checkbox" name="hideEmpty" defaultChecked={data.tvHideEmpty}/> Pular painéis operacionais sem registros</label>
   <label><input type="checkbox" name="includeDistributed" defaultChecked={data.tvIncludeDistributed}/> Incluir distribuídos de todas as filiais destinados a SSA</label>
   {!enabled.length&&<p role="alert">Selecione pelo menos um painel.</p>}<Button busy={busy} disabled={!enabled.length}>Salvar configuração da TV</Button>
 </form>;
}
export function TVSettings(){const q=useRead('settings');return <section className="panel ssa-block"><h2><Monitor size={20}/> Modo TV · painéis e rotação</h2><Result q={q}>{d=><Configuration data={d}/>}</Result></section>;}
