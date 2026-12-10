import {useQuery, useQueryClient} from '@tanstack/react-query';
import {useEffect, useRef, useState, type FormEvent, type ReactNode} from 'react';
import {Link, useSearchParams} from 'react-router-dom';
import {api, can, number, save, type User} from '../api';
import {usePortal} from '../App';
import {Button, Empty, Skeleton, useFeedback} from '../ui';
import {positivePage} from './route-values';
import {useImportFeedback} from './import-feedback';

export const root='/operacional/';
export type Row = Record<string, any>;
export function useRead<T=any>(path:string, enabled=true, interval=60000) {
  const {user}=usePortal();
  return useQuery<T,Error>({queryKey:['ssa',user.id,user.branchId,path],queryFn:({signal})=>api('/ssa/'+path,{signal}),enabled,retry:false,refetchInterval:interval||false});
}
export function useLive(enabled=true){
  const client=useQueryClient();
  const {user}=usePortal();
  const [degraded,setDegraded]=useState(false);
  useEffect(()=>{if(!enabled)return;const es=new EventSource('/api/ssa/events');
    let debounce:number|undefined;
    const changed=new Set<string>();
    const routes:Record<string,RegExp>={
      operations:/^(dashboard|trips|yard|documents|tracking|appointments|appointment-suggestions|treatments|occurrences|evidence|productivity|distribution|customers)([/?]|$)/,
      tracking:/^(tracking|integrations|dashboard|trips|appointments)([/?]|$)/,
      imports:/^(imports|integrations)([/?]|$)/,
      publication:/^(scheduling-queue|scheduling-rules|scheduling-imports|dashboard|trips|transfers|documents|yard|tracking|appointments|appointment-suggestions|occurrences|history|warehouse|distribution|customers|integrations|imports)([/?]|$)/,
    };
    const update=(event:MessageEvent)=>{
     setDegraded(false);
     const {scopes}=JSON.parse(event.data) as {scopes:string[]};
     for(const scope of scopes)changed.add(scope);
     if(!changed.size)return;
     window.clearTimeout(debounce);
     debounce=window.setTimeout(()=>{
      const active=[...changed];
      changed.clear();
      void client.invalidateQueries({queryKey:['ssa',user.id,user.branchId],predicate:query=>
        active.some(scope=>routes[scope]?.test(String(query.queryKey[3])))});
      if(active.includes('tracking'))void client.invalidateQueries({queryKey:['tracking']});
     },180);
    };
    es.onopen=()=>setDegraded(false);
    es.onerror=()=>setDegraded(true);
    es.addEventListener('update',update);
    return ()=>{window.clearTimeout(debounce);es.close();};
  },[client,enabled,user.id,user.branchId]);
  return enabled&&degraded;
}
export function stamp(value?: string){return value ? new Date(value).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short',timeZone:'America/Bahia'}) : '—';}
export function dayLabel(value?:string){return value ? value.slice(0,10).split('-').reverse().join('/') : '—';}
export function display(v:any):string{return v==null||v===''?'—':typeof v==='number'?number(v):typeof v==='boolean'?(v?'Sim':'Não'):String(v);}
export function Access({user,action='view',children}:{user:User,action?:string,children:ReactNode}){return can(user,'operational',action)?<>{children}</>:null;}
export function Result({q,children,loadingVariant='content'}:{loadingVariant?:'content'|'table';q:{isPending:boolean;isFetching?:boolean;error:Error|null;data?:any;refetch?:()=>unknown},children:(data:any)=>ReactNode}){
  const failure=q.error&&<div className="query-state" role="alert"><span>{q.error.message}</span>
   {q.refetch&&<Button type="button" variant="secondary" busy={q.isFetching} onClick={()=>void q.refetch?.()}>Tentar novamente</Button>}
  </div>;
  if(failure&&q.data==null)return failure;
  if(q.isPending)return <Skeleton variant={loadingVariant}/>;
  return <>{failure}{children(q.data)}</>;
}
export function Head({title,children,sub}:{title:string,children?:ReactNode,sub?:string}){return <div className="page-heading"><div><h1>{title}</h1>{sub&&<p>{sub}</p>}</div><div className="ssa-actions">{children}</div></div>;}
export function useFilters(){const [params,setParams]=useSearchParams();const set=(key:string,v:string)=>{setParams(previous=>{const p=new URLSearchParams(previous);if(key!=='page')p.delete('page');if(v||key==='filter')p.set(key,v);else p.delete(key);return p;},{replace:true});};return {params,set,page:positivePage(params.get('page'))};}
export type Col = [title:string, cell: string | ((row:Row)=>ReactNode),className?:string];
export function Grid({cols,rows,empty='Nenhum registro encontrado.',sticky=false}:{cols:Col[],rows:Row[],empty?:string,sticky?:boolean}){
  if(!rows.length)return <Empty title={empty} description=""/>;
  return <div className={'table-scroll ssa-grid'+(sticky?' sticky':'')} tabIndex={0} role="region" aria-label="Tabela operacional"><table><thead><tr>{cols.map(([h,,cls])=><th scope="col" className={cls} key={h}>{h}</th>)}</tr></thead><tbody>{rows.map((r,i)=><tr key={r.id??r.trip??i}>{cols.map(([h,c,cls])=><td className={cls} key={h} data-label={h}>{typeof c==='string'?display(r[c]):c(r)}</td>)}</tr>)}</tbody></table></div>;
}
export function Pager({page,total,size,set}:{page:number,total:number,size:number,set:(p:number)=>void}){return <div className="table-footer"><span>{number(total)} registros · Página {page} de {Math.max(1,Math.ceil(total/size))}</span><div><Button variant="ghost" disabled={page<=1} onClick={()=>set(page-1)}>Anterior</Button><Button variant="ghost" disabled={page*size>=total} onClick={()=>set(page+1)}>Próxima</Button></div></div>;}
export function docLink(params:Record<string,string>={}){return root+'documentos?'+new URLSearchParams(params);}
export const docCell=(r:Row)=><Link to={root+'documentos/'+encodeURIComponent(r.id)}>{r.number}</Link>;
export const tripCell=(r:Row)=>r.trip?<Link to={root+'torre?q='+encodeURIComponent(r.trip)}>{r.trip}</Link>:'—';
export function fmtBucket(key:string){if(/^d\d+$/.test(key)){const n=Number(key.slice(1));return n===0?'Hoje':n===1?'Amanhã':'D+'+n;}return ({overdue:'Vencidos',other:'Outros',none:'Sem prazo',delivered:'Entrega confirmada',closed:'Encerrado'} as Record<string,string>)[key]||key;}
export function Bucket({v}:{v:string}){return <span className={'ssa-tag '+v}>{fmtBucket(v||'none')}</span>;}
export function fields(form:HTMLFormElement){return Object.fromEntries(Array.from(new FormData(form)).filter(([,v])=>v!==''));}
export function useWrite(){
 const [busy,setBusy]=useState(false);const inFlight=useRef(false);const {toast}=useFeedback();const qc=useQueryClient();
 const notifyImport = useImportFeedback();
 async function write(fn: () => Promise<unknown>, onComplete: () => Promise<void>) {
   if (inFlight.current) return;
   inFlight.current = true;
   setBusy(true);
   try {
     await fn();
     await onComplete();
   } catch (error) {
     toast(error instanceof Error ? error.message : 'Falha ao registrar a operação.', true);
   } finally {
     inFlight.current = false;
     setBusy(false);
   }
 }
 function run(fn: () => Promise<unknown>, success?: string) {
   return write(fn, async () => {
     await qc.invalidateQueries({queryKey:['ssa']});
     if (success) toast(success);
   });
 }
 function runImport(fn: () => Promise<unknown>) {
   return write(fn, notifyImport);
 }
 return {busy,run,runImport};
}
export function WriteForm({path,method='POST',prepare,after,children,label='Salvar',message='Registro salvo.',className='ssa-form'}:{path:string,method?:string,prepare?:(values:Row)=>Row,after?:(data:any)=>void,children:ReactNode,label?:string,message?:string,className?:string}){
 const {busy,run}=useWrite();
 return <form className={className} onSubmit={(e:FormEvent<HTMLFormElement>)=>{e.preventDefault();const form=e.currentTarget;void run(async()=>{const body=fields(form);const result=await save('/ssa/'+path,prepare?prepare(body):body,method);after?.(result);},message);}}>{children}<div><Button busy={busy}>{label}</Button></div></form>;
}

