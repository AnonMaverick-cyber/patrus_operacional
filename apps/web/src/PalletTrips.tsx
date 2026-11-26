import {useQuery,useQueryClient} from '@tanstack/react-query';
import {useEffect,useRef,useState,type FormEvent} from 'react';
import {Link,useSearchParams} from 'react-router-dom';
import {ArrowDownLeft,ArrowUpRight,Boxes,CalendarClock,CheckCircle2,ClipboardList,Truck,Users} from 'lucide-react';
import {usePortal} from './App';
import {api,can,number,save,today} from './api';
import {uuid} from './id';
import {Lookup} from './Lookup';
import {Button,Field,Modal,useFeedback} from './ui';
import {Grid,Head,Pager,Result,dayLabel,display,stamp,type Row,type Col} from './ssa/common';
const labels:Record<string,string>={WAITING:'Aguardando retorno',PENDING:'Pendente',PARTIAL:'Devolução parcial',SETTLED:'Regularizado',TRANSFERRED:'Transferência registrada'};
type Area='mixed'|'transfer'|'returns'|'drivers'|'history';
const titles:Record<Area,string>={mixed:'Viagens mistas',transfer:'Viagens de transferência',returns:'Prestação de contas por viagem',drivers:'Acompanhamento por motorista',history:'Histórico de viagens'};
function usePal(path:string,enabled=true){const {user}=usePortal();return useQuery({queryKey:['pallet-trips',user.id,user.branchId,path],queryFn:()=>api('/pallet-trips'+path),enabled,retry:false});}
const indicators=[
 ['transferTrips','Viagens de transferência','/viagens/transferencias',Truck],['mixedTrips','Viagens mistas','/viagens/mistas',ClipboardList],
 ['sentTransfers','Transferências enviadas','/viagens/transferencias?direction=sent',ArrowUpRight],['receivedTransfers','Transferências recebidas','/viagens/transferencias?direction=received',ArrowDownLeft],
 ['pendingPallets','Paletes pendentes de devolução','/viagens/retornos?outstanding=1',Boxes],['pendingDrivers','Motoristas com pendências','/viagens/motoristas',Users],
 ['awaitingTrips','Viagens aguardando prestação de contas','/viagens/retornos?status=WAITING',CalendarClock],['settledTrips','Viagens regularizadas','/viagens/mistas?status=SETTLED',CheckCircle2]
] as const;
export function PalletDashboard(){
 const {user}=usePortal(),q=usePal('/dashboard',can(user,'pallets'));if(!can(user,'pallets'))return <h1>Acesso restrito</h1>;
 return <div className="ssa"><Head title="Gestão de paletes" sub={'Operação de viagens · '+user.branch.name}/><Result q={q}>{d=><div className="ssa-kpis">{indicators.map(([k,l,url,Icon])=><Link className="panel ssa-kpi" key={k} to={url}><span><Icon size={17}/>{l}</span><strong>{number(d[k])}</strong></Link>)}</div>}</Result></div>;
}
function useRegister(close:()=>void){
 const {toast}=useFeedback(),client=useQueryClient(),[busy,setBusy]=useState(false),key=useRef(uuid()),previous=useRef('');
 async function submit(path:string,body:Row,message:string){if(busy)return;const signature=path+JSON.stringify(body);if(previous.current!==signature){previous.current=signature;key.current=uuid();}setBusy(true);try{await save(path,body,'POST',key.current);await client.invalidateQueries({queryKey:['pallet-trips']});toast(message);close();}catch(err){toast((err as Error).message,true);}finally{setBusy(false);}}
 return {busy,submit,toast};
}
function TripRegistration({transfer,close}:{transfer:boolean,close:()=>void}){
 const {user}=usePortal(),{busy,submit,toast}=useRegister(close);
 const [trip,setTrip]=useState(''),[driver,setDriver]=useState(''),[origin,setOrigin]=useState(user.branchId),[dest,setDest]=useState(''),[lookup,setLookup]=useState('');
 useEffect(()=>{const t=setTimeout(()=>setLookup(trip.trim()),250);return ()=>clearTimeout(t)},[trip]);
 const identity=usePal('/driver-lookup?trip='+encodeURIComponent(lookup),!transfer&&!!lookup);
 const known=lookup===trip.trim()?identity.data:null;
 function register(e:FormEvent<HTMLFormElement>){
  e.preventDefault();const f=new FormData(e.currentTarget),quantity=Number(f.get('quantity')),driverId=known?.driverId||driver;
  if(transfer&&(!origin||!dest||origin===dest)){toast('Selecione duas filiais diferentes.',true);return;}
  if(!transfer&&!driverId){toast('Selecione o motorista cadastrado para esta viagem.',true);return;}
  void submit('/pallet-trips',transfer?{kind:'TRANSFER',originId:origin,destinationId:dest,trip:trip.trim(),trailer:f.get('trailer'),date:f.get('date'),rps:f.get('rps'),quantity}:{kind:'MIXED',trip:trip.trim(),driverId,quantity},'Viagem registrada.');
 }
 return <Modal title={transfer?'Registrar viagem de transferência':'Registrar viagem mista'} onClose={close}><form onSubmit={register} className="ssa-form">
 {transfer&&<><Field label="Filial remetente"><Lookup type="branches" label="Filial remetente" value={origin} initialLabel={user.branch.code+' — '+user.branch.name} onChange={setOrigin} required/></Field><Field label="Filial destinatária"><Lookup type="branches" label="Filial destinatária" value={dest} onChange={setDest} required/></Field></>}
 <Field label="Número da viagem"><input name="trip" required value={trip} maxLength={150} onChange={e=>setTrip(e.target.value)} autoComplete="off"/></Field>
 {transfer?<><Field label="Identificação do baú"><input name="trailer" required maxLength={100}/></Field><Field label="Data da transferência"><input name="date" type="date" defaultValue={today()} required/></Field><Field label="Número do RPS"><input name="rps" required maxLength={100}/></Field></>:known?.driverId?<Field label="Motorista identificado na viagem"><input readOnly value={known.driver}/></Field>:<Field label="Motorista"><Lookup label="Motorista" value={driver} onChange={setDriver} type="drivers" required/></Field>}
 <Field label="Quantidade total de paletes"><input type="number" name="quantity" min="1" step="1" required/></Field><div className="form-footer"><Button busy={busy}>Registrar viagem</Button></div></form></Modal>;
}
function ReturnEntry({row,done}:{row:Row,done:()=>void}){
 const {busy,submit}=useRegister(done);
 return <form className="ssa-form" onSubmit={e=>{e.preventDefault();void submit('/pallet-trips/'+row.id+'/returns',{quantity:Number(new FormData(e.currentTarget).get('quantity'))},'Prestação de contas registrada.');}}><Field label="Quantidade devolvida" hint={'Saldo desta viagem: '+number(row.pending)+' paletes.'}><input name="quantity" type="number" min={0} max={row.pending} step={1} required/></Field><Button busy={busy}>Registrar retorno</Button></form>;
}
function PalletDetail({id,returning,close}:{id:string,returning:boolean,close:()=>void}){
 const q=usePal('/'+encodeURIComponent(id)),{user}=usePortal();return <Modal title={returning?'Registrar retorno por viagem':'Detalhes da viagem'} wide onClose={close}><Result q={q}>{d=>{const r=d.trip;return <><h3>Viagem {r.trip}</h3><dl className="ssa-facts">{[['Data',dayLabel(r.date)],['Motorista',r.driver],['Situação',labels[r.status]],['Registrados',r.quantity],['Devolvidos',r.returned],['Pendentes',r.pending],...(r.kind==='TRANSFER'?[['Origem',r.origin],['Destino',r.destination],['Baú',r.trailer],['RPS',r.rps]]:[])].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{display(v)}</dd></div>)}</dl>{returning&&r.pending>0&&can(user,'returns','create')&&<ReturnEntry row={r} done={close}/>}<h3>Histórico dos abatimentos</h3><Grid rows={d.returns||[]} cols={[[ 'Data',r=>stamp(r.date)],['Quantidade devolvida','quantity'],['Responsável','userName'],['Observação','note']]}/></>}}</Result></Modal>;
}
export function PalletTrips({area}:{area:Area}){
 const {user}=usePortal(),[p,setParams]=useSearchParams(),[create,show]=useState(false),[detail,select]=useState<{id:string,returning:boolean}|null>(null);
 const module=area==='transfer'?'transfers':area==='returns'?'returns':area==='history'?'pallets':'dispatches';const allowed=can(user,module)&&can(user,'pallets');
 const driverId=p.get('driverId')||'',driverName=p.get('driverName')||'',criteria=new URLSearchParams(p);criteria.delete('driverName');
 const page=Number(p.get('page'))||1;
 if(area==='transfer')criteria.set('kind','TRANSFER');else if(area!=='history')criteria.set('kind','MIXED');
 const list=usePal('?'+criteria,allowed&&(area!=='drivers'||!!driverId)),driverMetrics=usePal('/dashboard?driverId='+encodeURIComponent(driverId),area==='drivers'&&!!driverId&&allowed);
 const set=(k:string,v:string)=>{const n=new URLSearchParams(p);if(k!=='page')n.delete('page');if(v)n.set(k,v);else n.delete(k);setParams(n,{replace:true});};
 if(!allowed)return <h1>Acesso restrito</h1>;
 const cols:Col[]=[['Viagem',r=><button className="text-button" onClick={()=>select({id:r.id,returning:false})}>{r.trip||'Sem identificação'}</button>],['Data',r=>dayLabel(r.date)],['Tipo',r=>r.kind==='MIXED'?'Mista':'Transferência'],['Motorista',r=>r.driverId?<Link to={'/viagens/motoristas?'+new URLSearchParams({driverId:r.driverId,driverName:r.driver||''})}>{r.driver}</Link>:display(r.driver)],...(area==='transfer'||area==='history'?[['Remetente','origin'],['Destinatária','destination'],['Baú','trailer'],['RPS','rps']] as Col[]:[]),['Total','quantity'],['Devolvido','returned'],['Saldo','pending'],['Situação',r=>labels[r.status]||r.status],['Ação',r=>r.legacy&&r.pending>0&&can(user,'returns','create')?<Link to="/returns">Registrar devolução conferida</Link>:r.kind==='MIXED'&&r.pending>0&&can(user,'returns','create')?<button className="text-button" onClick={()=>select({id:r.id,returning:true})}>Registrar retorno</button>:<button className="text-button" onClick={()=>select({id:r.id,returning:false})}>Histórico</button>]];
 return <div className="ssa"><Head title={titles[area]}>{['mixed','transfer'].includes(area)&&can(user,module,'create')&&<Button onClick={()=>show(true)}>{area==='mixed'?'Nova viagem mista':'Nova transferência'}</Button>}</Head>
 {area==='drivers'&&<section className="panel ssa-block"><Field label="Consultar motorista"><Lookup type="drivers" label="Consultar motorista" initialLabel={driverName} value={driverId} onChange={id=>set('driverId',id)}/></Field>{driverId&&<Result q={driverMetrics}>{d=><dl className="ssa-facts">{[['Retirados',d.issuedPallets],['Devolvidos',d.returnedPallets],['Saldo pendente',d.pendingPallets],['Viagens mistas',d.mixedTrips]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{display(v)}</dd></div>)}</dl>}</Result>}</section>}
 {(area!=='drivers'||!!driverId)&&<section className="panel"><div className="ssa-toolbar"><Field label="Buscar por número da viagem"><input value={p.get('q')||''} onChange={e=>set('q',e.target.value)} placeholder="Informe o número da viagem"/></Field><Field label="Situação da viagem"><select value={p.get('status')||''} onChange={e=>set('status',e.target.value)}><option value="">Todas</option>{Object.entries(labels).filter(([k])=>area!=='transfer'||k==='TRANSFERRED').map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></Field><Field label="Data inicial"><input type="date" value={p.get('from')||''} onChange={e=>set('from',e.target.value)}/></Field><Field label="Data final"><input type="date" value={p.get('to')||''} onChange={e=>set('to',e.target.value)}/></Field></div><Result q={list}>{d=><><Grid rows={d.rows} cols={cols} sticky/><Pager total={d.total} size={d.pageSize} page={page} set={n=>set('page',String(n))}/></>}</Result></section>}
 {create&&<TripRegistration transfer={area==='transfer'} close={()=>show(false)}/>} {detail&&<PalletDetail id={detail.id} returning={detail.returning} close={()=>select(null)}/>}</div>;
}
