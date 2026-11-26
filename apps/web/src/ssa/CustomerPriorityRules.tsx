import {Field,Button} from '../ui';
import {save} from '../api';
import {Grid,Result,WriteForm,useRead,useWrite,type Row} from './common';
const parties:Record<string,string>={payer:'Tomador',sender:'Remetente',recipient:'Destinatário',receiver:'Recebedor'};
export function CustomerPriorityRules(){
 const q=useRead('settings/customer-rules'),settings=useRead('settings'),{busy,run}=useWrite();
 return <Result q={q}>{d=><section className="panel ssa-block"><h2>Prioridades específicas de clientes</h2><p>Regras explícitas por CPF/CNPJ e papel no documento. Uma regra de baixa prioridade não reduz a urgência calculada pelo prazo. Alterações da supervisão continuam auditadas.</p>
 <Result q={settings}>{p=><WriteForm path="settings" method="PATCH" prepare={v=>({priorityEnabled:v.priorityEnabled==='on'})}><label><input type="checkbox" name="priorityEnabled" defaultChecked={p.priorityEnabled}/> Ativar classificação automática de prioridades</label></WriteForm>}</Result>
 <Grid rows={d.rules} cols={[[ 'Papel',r=>parties[r.party]],['CPF/CNPJ','document'],['Prioridade','priority'],['Justificativa','reason'],['Ativa','active'],['Ação',r=><button className="text-button" disabled={busy} onClick={()=>run(()=>save('/ssa/settings/customer-rules',{rules:d.rules.map((x:Row)=>x.party===r.party&&x.document===r.document?{...x,active:!x.active}:x)},'PATCH'),'Regra atualizada.')}>{r.active?'Desativar':'Ativar'}</button>]]}/>
 <form className="ssa-form" onSubmit={e=>{e.preventDefault();const form=e.currentTarget,p=Object.fromEntries(new FormData(form));void run(async()=>{await save('/ssa/settings/customer-rules',{rules:[...d.rules,{...p,active:true}]},'PATCH');form.reset();},'Regra cadastrada.');}}>
 <Field label="Papel do cliente"><select name="party">{Object.entries(parties).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></Field><Field label="CPF/CNPJ do cliente (somente dígitos)"><input name="document" pattern="[0-9]{11}|[0-9]{14}" inputMode="numeric" required/></Field><Field label="Prioridade do cliente"><select name="priority">{['P0','P1','P2','P3','P4'].map(k=><option key={k}>{k}</option>)}</select></Field><Field label="Justificativa da regra"><input name="reason" minLength={3} maxLength={300} required/></Field><Button busy={busy}>Cadastrar regra</Button></form></section>}</Result>;
}
