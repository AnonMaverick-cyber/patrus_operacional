import {useState} from 'react';
import {Building2,ChevronRight,Layers3,Package,Users,X} from 'lucide-react';
import {number} from '../api';
import type {Row} from './common';

export type DocumentGroup={dimension:string;label:string};
const labels:Record<string,string>={sender_name:'Remetente',service_customer:'Tomador',recipient_name:'Destinatário',destination_branch:'Destino',operational_route:'Rota',document_type:'Tipo de documento',document_status:'Status Benner'};
export function UnshippedDirectory({groups,sensitive,selected,onSelect}:{groups:Row[];sensitive:boolean;selected:DocumentGroup|null;onSelect:(group:DocumentGroup|null)=>void}){
  const [dimension,setDimension]=useState(sensitive?'sender_name':'destination_branch');
  const [term,setTerm]=useState(''),[order,setOrder]=useState('documents');
  const normalize=(s:string)=>s.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('pt-BR');
  const all=groups.filter(g=>g.dimension===dimension);
  const rows=all.filter(g=>normalize(g.label).includes(normalize(term))).sort((a,b)=>order==='name'?a.label.localeCompare(b.label,'pt-BR'):Number(b[order]??0)-Number(a[order]??0)||a.label.localeCompare(b.label,'pt-BR'));
  return <aside className="ne-directory" aria-label="Organizar documentos por grupo">
    <header><span className="ne-directory-icon"><Users size={20}/></span><div><h2>Organizar documentos</h2><p>Selecione um grupo para trabalhar.</p></div></header>
    <label className="ne-control">Agrupar documentos por<select value={dimension} onChange={e=>{setDimension(e.target.value);setTerm('');onSelect(null);}}>{Object.entries(labels).filter(([key])=>sensitive||!['sender_name','service_customer','recipient_name'].includes(key)).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
    <label className="ne-control">Buscar grupo<input value={term} onChange={e=>setTerm(e.target.value)} placeholder={'Buscar '+labels[dimension].toLocaleLowerCase('pt-BR')} /></label>
    <div className="ne-directory-tools"><span>{number(all.length)} grupos</span><label>Ordenar<select aria-label="Ordenar grupos" value={order} onChange={e=>setOrder(e.target.value)}><option value="documents">Mais documentos</option><option value="volumes">Mais volumes</option><option value="name">Nome A–Z</option></select></label></div>
    <button type="button" className="ne-group-all" aria-pressed={!selected} onClick={()=>onSelect(null)}><Layers3 size={17}/>Todos os grupos{selected&&<X size={15}/>}</button>
    <ul className="ne-group-list">{rows.map((group,index)=><li key={group.label}><button type="button" className="ne-group" aria-pressed={selected?.dimension===dimension&&selected.label===group.label} onClick={()=>onSelect({dimension,label:group.label})}>
      <span className="ne-group-avatar" data-tone={index%4}><Building2 size={17}/></span><span className="ne-group-name">{group.label}<small><Package size={12}/>{group.volumes==null?'Volumes não informados':number(Number(group.volumes))+' volumes'}</small></span><span className="ne-group-count"><b>{number(group.documents)}</b><small>docs.</small></span><ChevronRight size={15}/>
    </button></li>)}</ul>
    {!rows.length&&<p className="ne-directory-empty">Nenhum grupo encontrado.</p>}
  </aside>;
}
