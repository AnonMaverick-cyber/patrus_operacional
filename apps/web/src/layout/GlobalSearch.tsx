import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Search, ArrowUpRight, X } from 'lucide-react';
import { api, type User } from '../api';
import { Button, Field, Modal, Skeleton } from '../ui';

type SearchItem = {kind:string; title:string; subtitle?:string; path:string};
const categories:Record<string,string>={document:'Documentos logísticos',trip:'Viagens',branch:'Filiais'};
export function GlobalSearch({user,onClose}:{user:User;onClose:()=>void}) {
  const [text,setText]=useState(''),[term,setTerm]=useState('');
  const input=useRef<HTMLInputElement>(null),navigate=useNavigate();
  useEffect(()=>{input.current?.focus();},[]);
  useEffect(()=>{const timer=setTimeout(()=>setTerm(text.trim()),250);return()=>clearTimeout(timer);},[text]);
  const result=useQuery<{items:SearchItem[];total:number}>({
    queryKey:['global-search',user.id,user.branchId,term],
    queryFn:()=>api('/global-search?q='+encodeURIComponent(term)),
    enabled:term.length>=2,retry:false,
  });
  return <Modal title="Busca global" subtitle="Consulte documentos, notas fiscais, viagens, placas, clientes e cadastros da sua filial." onClose={onClose} wide>
    <form className="shell-search-form" onSubmit={e=>{e.preventDefault();if(text.trim().length>=2){navigate('/search?q='+encodeURIComponent(text.trim()));onClose();}}}>
      <Field label="Pesquisar no portal">
        <div className="shell-search-input">
          <Search size={19} aria-hidden="true"/>
          <input ref={input} value={text} maxLength={120} onChange={e=>setText(e.target.value)}
            placeholder="Documento, viagem, placa ou nome" autoComplete="off" enterKeyHint="search"/>
          {text && <button type="button" className="shell-search-clear" aria-label="Limpar busca"
            onClick={()=>{setText('');input.current?.focus();}}><X size={16} aria-hidden="true"/></button>}
        </div>
      </Field>
      <Button type="submit" disabled={text.trim().length<2}>Consultar movimentações</Button>
    </form>
    <div className="shell-search-results" aria-live="polite" aria-busy={result.isFetching}>
      {text.trim().length<2?<p className="muted">Digite pelo menos dois caracteres.</p>:term!==text.trim()||result.isPending?<Skeleton/>:result.error?<p role="alert" className="notice">{result.error.message}</p>:<>
        <p className="shell-search-count">{result.data?.items.length||0} resultados apresentados nesta consulta</p>
        {Object.entries(categories).map(([kind,label])=>{
          const items=result.data?.items.filter(item=>item.kind===kind)||[];
          return items.length>0&&<section key={kind} aria-label={label}><h3>{label}</h3>{items.map(item=><Link key={item.path} to={item.path} onClick={onClose} className="shell-search-result"><div><strong>{item.title}</strong>{item.subtitle&&<small>{item.subtitle}</small>}</div><ArrowUpRight size={16}/></Link>)}</section>;
        })}
        {!result.data?.items.length&&<p className="muted">Nenhum resultado na filial e nas áreas autorizadas.</p>}
      </>}
    </div>
  </Modal>;
}
