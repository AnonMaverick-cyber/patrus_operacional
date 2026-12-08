import { Link } from 'react-router-dom';
import { ChevronDown, Minus, Plus } from 'lucide-react';
import { accessibleModules } from '../portal-modules';

type Modules=ReturnType<typeof accessibleModules>;
export function ShellNavigation({modules,current,pathname,collapsed,closed,setClosed,focused=false}:{
  modules:Modules;current?:Modules[number];pathname:string;collapsed:boolean;closed:string[];setClosed:(value:string[])=>void;focused?:boolean;
}) {
  const toggle=(key:string)=>setClosed(closed.includes(key)?closed.filter(x=>x!==key):[...closed,key]);
  const groupFor=(module:Modules[number])=>
    'group' in module && typeof module.group==='string' ? module.group :
    ({home:'INÍCIO',operational:'OPERACIONAL',settings:'ADMINISTRAÇÃO',admin:'ADMINISTRAÇÃO'} as Record<string,string>)[module.key]||'PORTAL';
  const groups=[...new Set(modules.map(groupFor))];
  return <nav aria-label="Menu principal" className="shell-navigation">{groups.map(group=>{
    const members=modules.filter(module=>groupFor(module)===group);
    const showLabel=members.length>1 || members[0].label.toLocaleUpperCase('pt-BR')!==group;
    return <div className="nav-group" key={group}>
    {!collapsed&&showLabel&&<p>{group}</p>}
    {members.map(module=>{
      const isCurrent=current?.key===module.key;
      const moduleKey=focused&&!isCurrent?'open:module:'+module.key:'module:'+module.key;
      const expanded=focused&&!isCurrent?closed.includes(moduleKey):!closed.includes(moduleKey);
      return <div key={module.key} className="shell-nav-module" data-module={module.key}>
        <div className="shell-nav-heading"><Link to={module.sections[0].pages[0][0]} className={isCurrent?'active':''} aria-label={module.label} title={module.label} aria-current={module.sections[0].pages[0][0]===pathname && (collapsed || !expanded || module.sections.length===1)?'page':undefined}><module.icon size={18}/>{!collapsed&&<span>{module.label}</span>}</Link>
          {!collapsed&&module.sections.length>1&&<button type="button" className="shell-nav-toggle" aria-label={(expanded?'Recolher ':'Expandir ')+module.label} aria-expanded={expanded} onClick={()=>toggle(moduleKey)}>{expanded?<Minus size={15}/>:<Plus size={15}/>}</button>}
        </div>
        {!collapsed&&module.sections.length>1&&expanded&&module.sections.map(section=>{
          const key=module.key+':'+section.label,selected=section.pages.some(p=>p[0]===pathname);
          const open=selected?!closed.includes(key):closed.includes('open:'+key);
          if((focused||module.key==='operational')&&section.pages.length===1)return <div className="shell-nav-section" data-section={section.label} key={key}><div className="ct-nav-links"><Link to={section.pages[0][0]} className={selected?'active':''} aria-current={selected?'page':undefined}>{focused&&section.label==='Visão geral'?'Visão geral':section.pages[0][1]}</Link></div></div>;
          return <div className="shell-nav-section" data-section={section.label} key={key}>{focused?<div className="ops-nav-section-heading"><Link to={section.pages[0][0]} className={selected?'active':''} aria-current={section.pages[0][0]===pathname?'page':undefined}>{section.label}</Link><button className="shell-nav-toggle" type="button" aria-label={(open?'Recolher ':'Expandir ')+section.label} aria-expanded={open} onClick={()=>{if(selected)toggle(key);else toggle('open:'+key);}}>{open?<Minus size={13}/>:<Plus size={13}/>}</button></div>:<button className="shell-section-toggle" type="button" aria-expanded={open} onClick={()=>{
            if(selected)toggle(key);else toggle('open:'+key);
          }}>{section.label}<ChevronDown size={13} className={open?'':'closed'}/></button>}
          {open&&<div className="ct-nav-links">{(focused?section.pages.slice(1):section.pages).map(([path,label])=><Link key={path} to={path} className={pathname===path?'active':''} aria-current={pathname===path?'page':undefined}>{label}</Link>)}</div>}</div>;
        })}
      </div>;
    })}
  </div>;})}</nav>;
}
