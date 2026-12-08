import {useEffect,useState} from 'react';
import {Link,useSearchParams} from 'react-router-dom';
import {CalendarClock,Layers,MapPin,Search} from 'lucide-react';
import {Button,Field} from '../ui';
import {Result,stamp,useRead,type Row} from './common';
import {planningDays} from './tower-dates';
import './warehouse-region.css';

function selectedBranches(raw:string|null):string[] {
  try {const list=JSON.parse(raw||'[]');return Array.isArray(list)?list.filter(v=>typeof v==='string'):[];}catch{return [];}
}
const format=(value:number)=>value.toLocaleString('pt-BR');
const fold=(text:string)=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();

export function WarehouseRegion({params}:{params:URLSearchParams}){
  const [,navigate]=useSearchParams(),[search,setSearch]=useState(''),[expanded,expand]=useState(false);
  const city=params.get('city')||'';
  const [cityDraft,setCityDraft]=useState(city);
  useEffect(()=>setCityDraft(city),[city]);
  const branches=selectedBranches(params.get('currentBranches'));
  const query=new URLSearchParams(params);
  for(const key of ['warehouseDeadline','documentSort','page','pageSize'])query.delete(key);
  query.set('regional','1');
  const request=useRead('warehouse?'+query);
  function scope(changes:Record<string,string>){
    const next=new URLSearchParams(params);
    next.delete('page');
    for(const [key,value] of Object.entries(changes)){if(value)next.set(key,value);else next.delete(key);}
    return next;
  }
  function choose(list:string[]){navigate(scope({currentBranches:list.length?JSON.stringify(list):'',branch:''}));}
  return <Result q={request}>{d=>{
    if(!Array.isArray(d.rows))return <p className="notice">O painel regional estará disponível após reiniciar o servidor do portal.</p>;
    const days=planningDays(d.day);
    const metrics=[{key:'documents',label:'Em análise'}, {key:'overdue',label:'Vencidos'},...days.map(v=>({key:'d'+v.offset,label:v.label+' · '+v.date.slice(8)+'/'+v.date.slice(5,7)})),{key:'none',label:'Sem previsão'}];
    const rows:Row[]=d.rows,totals=Object.fromEntries(metrics.map(({key})=>[key,rows.reduce((n,r)=>n+r[key],0)]));
    const chosen=params.get('warehouseDeadline')||'documents';
    const options:string[]=(d.branches||[]).filter((b:string)=>fold(b||'Filial não informada').includes(fold(search)));
    function link(key:string,branch?:string){
      return {search:'?'+scope({warehouseDeadline:key==='documents'?'':key,...(branch===undefined?{}:{currentBranches:JSON.stringify([branch]),branch:''})}),hash:'#documentos-armazem'};
    }
    return <div className="warehouse-region">
      <section className="panel wr-scope"><header><MapPin aria-hidden="true"/><div><h2>Cobertura regional</h2><p>Escolha o destino e as filiais atuais informadas na base. Consulte a presença física confirmada no detalhe do documento.</p></div></header>
        <div className="wr-controls"><Field label="Região de atendimento"><select value={params.get('noServiceRegion')==='1'?'__missing':params.get('serviceRegion')||''} onChange={e=>navigate(scope({serviceRegion:e.target.value==='__missing'?'':e.target.value,noServiceRegion:e.target.value==='__missing'?'1':'',region:''}))}><option value="">Todas as regiões</option><option value="__missing">Sem região informada</option>{(d.regions||[]).filter(Boolean).map((r:string)=><option key={r}>{r}</option>)}</select></Field>
        <form className="wr-city" onSubmit={e=>{e.preventDefault();navigate(scope({city:cityDraft.trim()}));}}>
          <Field label="Cidade de destino"><input list="warehouse-cities" value={cityDraft} placeholder="Pesquisar cidade" onChange={e=>setCityDraft(e.target.value)}/></Field>
          <datalist id="warehouse-cities">{(d.cities||[]).filter(Boolean).map((name:string)=><option key={name} value={name}/>)}</datalist>
          <Button variant="secondary" type="submit" aria-label="Aplicar cidade de destino"><Search size={16}/></Button>
        </form>
        <div><span className="wr-label">Filiais atuais</span><Button type="button" variant="secondary" aria-expanded={expanded} onClick={()=>expand(!expanded)}><Search size={16}/>{branches.length?branches.length+' selecionada(s)':'Selecionar filiais'}</Button></div>
        <Link to="/operacional/armazem" onClick={()=>{setSearch('');expand(false);}}>Limpar filtros</Link></div>
        {expanded&&<fieldset className="wr-picker"><legend>Selecionar filiais atuais</legend><Field label="Pesquisar filial"><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Nome ou sigla"/></Field><div>{options.map(b=><label key={b}><input type="checkbox" checked={branches.includes(b)} onChange={()=>choose(branches.includes(b)?branches.filter(v=>v!==b):[...branches,b])}/>{b||'Filial não informada'}</label>)}{!options.length&&<p>Nenhuma filial corresponde à pesquisa.</p>}</div></fieldset>}
        {!!branches.length&&<div className="wr-tags">{branches.map(b=><button key={b} onClick={()=>choose(branches.filter(v=>v!==b))} aria-label={'Remover filial '+b}>{b||'Filial não informada'} ×</button>)}</div>}
        <details className="wr-period" open={params.has('dueFrom')||params.has('dueTo')||undefined}>
          <summary>Período de vencimento</summary>
          <div className="wr-controls">
            <Field label="Vencimento de"><input type="date" value={params.get('dueFrom')||''} max={params.get('dueTo')||undefined} onChange={e=>{if(e.target.validity.valid)navigate(scope({dueFrom:e.target.value,warehouseDeadline:''}));}}/></Field>
            <Field label="Vencimento até"><input type="date" value={params.get('dueTo')||''} min={params.get('dueFrom')||undefined} onChange={e=>{if(e.target.validity.valid)navigate(scope({dueTo:e.target.value,warehouseDeadline:''}));}}/></Field>
            {(params.has('dueFrom')||params.has('dueTo'))&&<Button variant="secondary" onClick={()=>navigate(scope({dueFrom:'',dueTo:''}))}>Limpar período</Button>}
          </div>
        </details>
      </section>
      <section className="panel wr-board"><header><CalendarClock aria-hidden="true"/><div><h2>Vencimentos por filial</h2><p>{format(totals.documents)} documentos no recorte · {format(d.general)} em aberto na operação</p></div></header>
        <div className="wr-metrics">{metrics.map(m=><Link key={m.key} to={link(m.key)} data-kind={m.key} aria-current={chosen===m.key?'true':undefined}><span>{m.label}</span><strong>{format(totals[m.key])}</strong></Link>)}</div>
        {rows.length>0?<div className="wr-table" tabIndex={0} role="region" aria-label="Matriz de vencimentos por filial"><table><thead><tr><th>Filial atual</th>{metrics.map(m=><th key={m.key}>{m.label}</th>)}<th>Volumes</th></tr></thead><tbody>{rows.map(r=><tr key={r.branch}><th scope="row">{r.branch||'Filial não informada'}</th>{metrics.map(m=><td key={m.key}>{r[m.key]?<Link to={link(m.key,r.branch)} aria-label={m.label+' em '+(r.branch||'filial não informada')+': '+r[m.key]}>{format(r[m.key])}</Link>:0}</td>)}<td>{format(r.volumes)}</td></tr>)}</tbody></table></div>:<p>Nenhum documento encontrado para as filiais e o destino selecionados.</p>}
        <footer><Layers size={15}/> Base operacional · referência mais recente dos documentos em aberto: {d.referenceAt?stamp(d.referenceAt):'indisponível'}</footer>
        {chosen!=='documents'&&<div className="wr-selection" role="status"><span>Documentos selecionados · <strong>{metrics.find(m=>m.key===chosen)?.label||'Prazo filtrado'}</strong></span><Link to={link('documents')}>Ver todos os prazos do recorte</Link></div>}
      </section></div>;
  }}</Result>;
}
