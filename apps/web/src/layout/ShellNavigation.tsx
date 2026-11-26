import { Link } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { accessibleModules } from '../portal-modules';

type Modules=ReturnType<typeof accessibleModules>;
export function ShellNavigation({modules,current,pathname,collapsed,closed,setClosed}:{
  modules:Modules;current?:Modules[number];pathname:string;collapsed:boolean;closed:string[];setClosed:(value:string[])=>void;
}) {
  const toggle=(key:string)=>setClosed(closed.includes(key)?closed.filter(x=>x!==key):[...closed,key]);
  const groupFor=(module:Modules[number])=>
    'group' in module && typeof module.group==='string' ? module.group :
    ({home:'INÍCIO',operational:'OPERACIONAL',pallets:'GESTÃO',settings:'ADMINISTRAÇÃO',admin:'ADMINISTRAÇÃO'} as Record<string,string>)[module.key]||'PORTAL';
  const groups=[...new Set(modules.map(groupFor))];
  return <nav aria-label="Menu principal" className="shell-navigation">{groups.map(group=><div className="nav-group" key={group}>
    {!collapsed&&<p>{group}</p>}
    {modules.filter(m=>groupFor(m)===group).map(module=>{
      const isCurrent=current?.key===module.key,expanded=!closed.includes('module:'+module.key);
      return <div key={module.key} className="shell-nav-module">
        <div className="shell-nav-heading"><Link to={module.sections[0].pages[0][0]} className={isCurrent?'active':''} aria-label={module.label} title={module.label} aria-current={isCurrent?'page':undefined}><module.icon size={18}/>{!collapsed&&<span>{module.label}</span>}</Link>
          {!collapsed&&module.sections.length>1&&<button type="button" className="shell-nav-toggle" aria-label={(expanded?'Recolher ':'Expandir ')+module.label} aria-expanded={expanded} onClick={()=>toggle('module:'+module.key)}><ChevronDown size={15} className={expanded?'':'closed'}/></button>}
        </div>
        {!collapsed&&module.sections.length>1&&expanded&&module.sections.map(section=>{
          const key=module.key+':'+section.label,selected=section.pages.some(p=>p[0]===pathname);
          const open=selected?!closed.includes(key):closed.includes('open:'+key);
          return <div className="shell-nav-section" key={key}><button className="shell-section-toggle" type="button" aria-expanded={open} onClick={()=>{
            if(selected)toggle(key);else toggle('open:'+key);
          }}>{section.label}<ChevronDown size={13} className={open?'':'closed'}/></button>
          {open&&<div className="ct-nav-links">{section.pages.map(([path,label])=><Link key={path} to={path} className={pathname===path?'active':''} aria-current={pathname===path?'page':undefined}>{label}</Link>)}</div>}</div>;
        })}
      </div>;
    })}
  </div>)}</nav>;
}
