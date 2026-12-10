import { useState } from 'react';
import { Field, Button } from '../ui';
import { save } from '../api';
import { useWrite } from './common';

export const modeLabels = {incremental:'Atualização incremental',full:'Base completa',historical:'Histórico'};
export type Mode = keyof typeof modeLabels;
type Alias = {source:string;target:string};
export type Template = {id:string;name:string;version:number;aliases:Alias[];mode:Mode};
export function ModeOptions() {
  return Object.entries(modeLabels).map(([key,label]) => <option key={key} value={key}>{label}</option>);
}
export function TemplateEditor({current,fields,select}:{current?:Template;fields:string[];select:(t:Template)=>void}) {
  const [name,setName]=useState(current?.name ?? ''),[mode,setMode]=useState<Mode>(current?.mode ?? 'incremental');
  const [aliases,setAliases]=useState<Alias[]>(current?.aliases ?? []);
  const {busy,run}=useWrite();
  function update(i:number,patch:Partial<Alias>) {
    setAliases(items=>items.map((item,j)=>i===j?{...item,...patch}:item));
  }
  return <details><summary>Salvar modelo versionado</summary><form className="ssa-form" onSubmit={e=>{
    e.preventDefault();
    void run(async()=>select(await save('/ssa/scheduling-imports/templates',{name,mode,aliases,
      previousVersion:name.trim()===current?.name ? current.version : 0})));
  }}><fieldset disabled={busy}><Field label="Nome do modelo"><input required maxLength={80} value={name} onChange={e=>setName(e.target.value)}/></Field>
    <Field label="Modo padrão"><select value={mode} onChange={e=>setMode(e.target.value as Mode)}><ModeOptions/></select></Field>
    {aliases.map((a,i)=><div className="ssa-actions" key={i}><Field label="Cabeçalho na origem"><input required maxLength={120} value={a.source} onChange={e=>update(i,{source:e.target.value})}/></Field>
      <Field label="Campo padrão"><select required value={a.target} onChange={e=>update(i,{target:e.target.value})}>
        <option value="">Selecione</option>{fields.map(f=><option key={f}>{f}</option>)}</select></Field>
      <Button type="button" onClick={()=>setAliases(aliases.filter((_,j)=>i!==j))}>Remover campo</Button></div>)}
    <Button type="button" disabled={aliases.length>=65} onClick={()=>setAliases([...aliases,{source:'',target:''}])}>Mapear cabeçalho</Button>
    <Button type="submit" busy={busy}>Salvar nova versão</Button></fieldset></form></details>;
}
