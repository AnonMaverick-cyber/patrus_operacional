import {z} from 'zod';
import {type Actor} from '../access';
import {db} from '../db';
import {audit} from '../ledger';

const defaults={
  reasons:['Aguardando transferência','Aguardando viagem','Falta de roteirização','Sem filial de destino','Mercadoria localizada em praça incorreta','Mercadoria não localizada','Falta parcial de volumes','Sobra de volumes','Avaria','Divergência documental','Pendente de conferência','Pendente de descarga','Aguardando retorno de outra filial','Pendência sistêmica confirmada','Outros motivos'],
  locations:['Praça','Doca','Baú','Área de transferência','Área de distribuição','Área de pendências','B2C','Área de sobras','Área de avarias'],
  ageDays:3,movementHours:48,deadlineHours:24,valueThreshold:null as number|null,
};
const choices=z.array(z.string().trim().min(1).max(160)).min(1).max(100).transform(v=>[...new Set(v)]);
export const policySchema=z.object({reasons:choices,locations:choices,ageDays:z.number().int().min(1).max(3650),movementHours:z.number().int().min(1).max(8760),deadlineHours:z.number().int().min(1).max(720),valueThreshold:z.number().positive().nullable()});
export async function unshippedPolicy(actor:Actor){
  const saved=await db.setting.findUnique({where:{key:'unshipped-policy:'+actor.branchId}});
  return {...defaults,...(saved?.value as Partial<typeof defaults>||{})};
}
export async function saveUnshippedPolicy(actor:Actor,policy:z.infer<typeof policySchema>){
  const key='unshipped-policy:'+actor.branchId;
  return db.$transaction(async tx=>{
    const old=await tx.setting.findUnique({where:{key}});
    await tx.setting.upsert({where:{key},create:{key,value:policy},update:{value:policy}});
    await audit(tx,actor,'CONFIGURE','unshipped-policy',actor.branchId,policy,old?.value);
    return {saved:true};
  });
}
