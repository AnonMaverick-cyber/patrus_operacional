import {z} from 'zod';
import {db,transaction} from '../db';
import {Actor,authorize} from '../access';
import {parse,ensure} from '../validation';
import {audit} from '../ledger';
const rule=z.object({party:z.enum(['payer','sender','recipient','receiver']),document:z.string().regex(/^(\d{11}|\d{14})$/),priority:z.enum(['P0','P1','P2','P3','P4']),reason:z.string().trim().min(3).max(300),active:z.boolean()}).strict();
export async function customerRules(a:Actor){authorize(a,'operational','approve');const r=await db.setting.findUnique({where:{key:'ssa-rules:'+a.branchId}});return {rules:z.array(rule).parse((r?.value as any)?.customerPriorities||[])};}
export async function saveCustomerRules(a:Actor,input:unknown){
 authorize(a,'operational','approve');const p=parse(z.object({rules:z.array(rule).max(100)}).strict(),input);
 ensure(new Set(p.rules.map(r=>r.party+':'+r.document)).size===p.rules.length,'Há regras duplicadas para o mesmo cliente e papel.');
 return transaction(async tx=>{const key='ssa-rules:'+a.branchId,value={customerPriorities:p.rules};await tx.setting.upsert({where:{key},create:{key,value},update:{value}});await audit(tx,a,'CONFIGURE','customer-priorities',a.branchId,p);return p;});
}
