import { useState } from 'react';
import { usePortal } from '../App';
import { can, save } from '../api';
import { Button, Field } from '../ui';
import { Result, useRead, useWrite } from './common';

type Query = Record<string,string|string[]>;
type Preset = {id:string; name:string; scope:'personal'|'team'; author:string; mine:boolean; query:Query; hiddenColumns:string[]};
type SetParams = (params:URLSearchParams)=>void;

export function SavedQueueFilters({params,apply,hiddenColumns,setColumns}:{
  params:URLSearchParams; apply:SetParams; hiddenColumns:string[]; setColumns:(columns:string[])=>void;
}) {
  const {user}=usePortal();
  const presets=useRead<Preset[]>('scheduling-filters');
  const {busy,run}=useWrite();
  const [id,setId]=useState('');
  const selected=presets.data?.find(p=>p.id===id);
  const [name,setName]=useState('');
  const [scope,setScope]=useState('personal');
  function restore(p:Preset) {
    const next=new URLSearchParams();
    for(const [key,value] of Object.entries(p.query))
      for(const item of Array.isArray(value)?value:[value]) next.append(key,item);
    apply(next);
    setColumns(p.hiddenColumns);
  }
  return <details><summary>Filtros salvos</summary>
    <form className="ssa-toolbar" onSubmit={event=>{
      event.preventDefault();
      const query:Query={};
      for(const key of new Set(params.keys())) {
        const values=params.getAll(key);
        if(key!=='page') query[key]=values.length===1?values[0]:values;
      }
      void run(async()=>{
        const result=await save('/ssa/scheduling-filters',{name,scope,query,hiddenColumns});
        setId(result.id);
      },'Filtro salvo.');
    }}>
      <Field label="Nome do filtro"><input required maxLength={80} value={name} onChange={e=>setName(e.target.value)}/></Field>
      <Field label="Visibilidade"><select value={scope} onChange={e=>setScope(e.target.value)}>
        <option value="personal">Pessoal</option>{can(user,'operational','create')&&<option value="team">Equipe da filial</option>}
      </select></Field>
      <Button busy={busy} disabled={!name.trim()}>Salvar filtro</Button>
    </form>
    <Result q={presets}>{()=><div className="ssa-toolbar">
      <Field label="Filtros disponíveis"><select value={id} onChange={e=>setId(e.target.value)}>
        <option value="">Selecione</option>{presets.data?.map(p=><option key={p.id} value={p.id}>
          {p.name} · {p.scope==='personal'?'Pessoal':'Equipe · '+p.author}
        </option>)}
      </select></Field>
      <Button disabled={!selected} onClick={()=>selected&&restore(selected)}>Aplicar filtro</Button>
      {selected?.mine&&<Button variant="ghost" busy={busy} onClick={()=>void run(async()=>{
        await save('/ssa/scheduling-filters/'+selected.id,{},'DELETE');
        setId('');
      },'Filtro excluído.')}>Excluir filtro</Button>}
    </div>}</Result>
  </details>;
}

const advancedFields = [
  ['number','Número do documento'],['recipient','Destinatário'],['cnpj','CNPJ do destinatário'],
  ['sender','Remetente'], ['issueBranch','Filial de emissão'], ['district','Bairro'], ['city','Cidade de destino'], ['invoice','Número NF'], ['currentTrip','Viagem atual'], ['driver','Motorista'], ['trailer2','Veículo 2'], ['trailer3','Veículo 3'],
  ['customerName','Razão social do cliente'],['unit','Unidade'],['occurrence','Situação de entrega'],
  ['note','Observação da tratativa'],['batchId','ID do lote'],
  ['issuedFrom','Emissão de','date'],['issuedTo','Emissão até','date'],
  ['dueFrom','Previsão de','date'],['dueTo','Previsão até','date'],
] as const;

export function AdvancedQueueFilters({params,apply,users}:{params:URLSearchParams;apply:SetParams;users:{name:string;count:number}[]}) {
  const [search,setSearch]=useState('');
  const [include,setInclude]=useState(params.getAll('sourceUser'));
  const [exclude,setExclude]=useState(params.getAll('excludeSourceUser'));
  const visible=users.filter(user=>user.name.toLocaleLowerCase().includes(search.toLocaleLowerCase()));
  return <form className="ssa-form" onSubmit={event=>{
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    const next=new URLSearchParams(params);
    for(const [key] of advancedFields) {
      const value=String(data.get(key)||'').trim();
      if(value)next.set(key,value);else next.delete(key);
    }
    next.delete('page');
    for(const [key,values] of [['sourceUser',include],['excludeSourceUser',exclude]] as const){
      next.delete(key);
      for(const value of values)next.append(key,value);
    }
    apply(next);
  }}>
    <div className="ssa-toolbar">{advancedFields.map(([key,label,...type])=><Field key={key} label={label}>
      <input name={key} type={type[0]||'text'} defaultValue={params.get(key)||''} maxLength={250}/>
    </Field>)}</div>
    <Field label="Pesquisar usuário de origem"><input value={search} onChange={e=>setSearch(e.target.value)}/></Field>
    {([['Incluir usuários',include,setInclude],['Excluir usuários',exclude,setExclude]] as const).map(([label,values,set])=>
      <fieldset key={label}><legend>{label}</legend>
        <Button type="button" variant="ghost" onClick={()=>set([...new Set([...values,...visible.map(u=>u.name)])])}>Selecionar todos os exibidos</Button>
        <Button type="button" variant="ghost" onClick={()=>set([])}>Limpar seleção</Button>
        {visible.map(u=><label key={u.name}><input type="checkbox" checked={values.includes(u.name)}
          onChange={e=>set(e.target.checked?[...values,u.name]:values.filter(v=>v!==u.name))}/>{u.name} ({u.count})</label>)}
      </fieldset>)}
    <Button type="submit">Aplicar filtros avançados</Button>
  </form>;
}
