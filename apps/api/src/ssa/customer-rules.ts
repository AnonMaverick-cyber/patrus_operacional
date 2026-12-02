import {z} from 'zod';
import {db,transaction} from '../db';
import {Actor,authorize} from '../access';
import {parse,ensure} from '../validation';
import {audit} from '../ledger';
const rule=z.object({party:z.enum(['payer','sender','recipient','receiver']),document:z.string().regex(/^(\d{11}|\d{14})$/),priority:z.enum(['P0','P1','P2','P3','P4']),reason:z.string().trim().min(3).max(300),active:z.boolean(),cargo:z.string().trim().max(80).optional(),channel:z.string().trim().max(80).optional(),operation:z.enum(['','B2B','B2C']).optional()}).strict();
const vehicle=z.object({plate:z.string().transform(v=>v.toUpperCase().replace(/[- ]/g,'')).pipe(z.string().regex(/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/)),base:z.string().trim().min(1).max(60)}).strict();
export async function customerRules(a:Actor){authorize(a,'operational','approve');const r=await db.setting.findUnique({where:{key:'ssa-rules:'+a.branchId}});return {vehicles:z.array(vehicle).parse((r?.value as any)?.vehicles||[]),rules:z.array(rule).parse((r?.value as any)?.customerPriorities||[])};}
export async function saveCustomerRules(a:Actor,input:unknown){
 authorize(a,'operational','approve');const p=parse(z.object({rules:z.array(rule).max(1000),vehicles:z.array(vehicle).max(5000).optional()}).strict(),input);
 ensure(new Set(p.rules.map(r=>r.party+':'+r.document)).size===p.rules.length,'Há regras duplicadas para o mesmo cliente e papel.');
 if(p.vehicles)ensure(new Set(p.vehicles.map(v=>v.plate)).size===p.vehicles.length,'Placa duplicada no cadastro.');
 return transaction(async tx=>{const key='ssa-rules:'+a.branchId,previous=await tx.setting.findUnique({where:{key}}),value={...(previous?.value as Record<string,any>||{}),customerPriorities:p.rules,...(p.vehicles?{vehicles:p.vehicles}:{})};await tx.setting.upsert({where:{key},create:{key,value},update:{value}});await audit(tx,a,'CONFIGURE','customer-priorities',a.branchId,p);return p;});
}
