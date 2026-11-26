import {db} from '../db';
import {bahiaDay,checkedDay} from './deadlines';
export async function generatedSummaries(branch:string,value:unknown){
 const day=checkedDay(value),prefix='ssa-summary:'+branch+':'+day;
 const rows=await db.setting.findMany({where:{key:{startsWith:prefix}},select:{key:true,value:true,updatedAt:true},orderBy:{key:'asc'}});
 return {day,rows:rows.map(r=>({id:r.key,summary:typeof r.value==='string'?r.value:(r.value as any).summary,generatedAt:r.updatedAt,scheduledTime:r.key.split(':').slice(3).join(':')||null}))};
}
export async function saveScheduledSummary(branch:string,time:string,summary:string){
 const key='ssa-summary:'+branch+':'+bahiaDay()+':'+time;
 await db.setting.upsert({where:{key},create:{key,value:{summary,scheduledTime:time}},update:{}});
}
