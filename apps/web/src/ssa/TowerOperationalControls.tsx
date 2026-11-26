import {MapPin, PackageCheck} from 'lucide-react';
import {Field} from '../ui';

type DistributedOrigin={value:string;docs?:number;trips?:number};
type TowerOperationalControlsProps={
 distributed:boolean;
 onlyDistributed:boolean;
 origin:string;
 origins:DistributedOrigin[];
 onDistributedChange:(enabled:boolean)=>void;
 onOnlyDistributedChange:(enabled:boolean)=>void;
 onOriginChange:(origin:string)=>void;
};

export function TowerOperationalControls({distributed,onlyDistributed,origin,origins,onDistributedChange,onOnlyDistributedChange,onOriginChange}:TowerOperationalControlsProps){
 return <section className="tower-scope-card" aria-label="Escopo operacional">
  <div className="tower-scope-unit"><span className="tower-scope-icon"><MapPin size={17}/></span><div><small>Unidade operacional</small><strong>SSA <span>Salvador</span></strong></div></div>
  <div className="tower-scope-distributed">
   <label className="tower-distributed-toggle"><input type="checkbox" checked={distributed} onChange={event=>onDistributedChange(event.target.checked)}/><span className="tower-switch" aria-hidden="true"/><span><strong>Antecipar cargas distribuídas</strong><small>Mostrar cargas já preparadas para transferência até SSA</small></span><PackageCheck size={19}/></label>
   {distributed&&<div className="tower-distributed-options">
    <Field label="Origem das cargas"><select value={origin||'all'} onChange={event=>onOriginChange(event.target.value)}><option value="all">Todas as filiais</option>{origins.map(item=><option key={item.value} value={item.value}>{item.value} · {item.trips??0} viagens · {item.docs??0} documentos</option>)}</select></Field>
    <label className="tower-distributed-only"><input type="checkbox" checked={onlyDistributed} onChange={event=>onOnlyDistributedChange(event.target.checked)}/>Mostrar somente distribuídos</label>
   </div>}
  </div>
 </section>;
}
