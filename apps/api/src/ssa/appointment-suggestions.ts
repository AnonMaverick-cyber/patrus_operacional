import {Prisma} from '@prisma/client';
import {db} from '../db';
import {paging} from './deadlines';

export function extractAppointmentHints(data:Record<string,unknown>){
 const fields=['AL','AD','BJ','AP','BI'];
 const hints:{field:string;text:string;date:string|null;time:string|null;requiresReview:true}[]=[];
 for(const field of fields){
  const text=String(data[field]||'');if(!/agend|entrega programada/i.test(text))continue;
  const dates=[...text.matchAll(/\b(\d{1,2})[\/-](\d{1,2})(?:[\/-](\d{4}))?\b/g)];
  const times=[...text.matchAll(/\b([01]?\d|2[0-3])[:h]([0-5]\d)\b/g)];
  if(!dates.length)hints.push({field,text,date:null,time:times.length===1?times[0][1].padStart(2,'0')+':'+times[0][2]:null,requiresReview:true});
  for(const match of dates){
   const candidate=match[3]?`${match[3]}-${match[2].padStart(2,'0')}-${match[1].padStart(2,'0')}`:null;
   const valid=candidate&&!isNaN(Date.parse(candidate))&&new Date(candidate).toISOString().slice(0,10)===candidate;
   hints.push({field,text,date:valid?candidate:null,time:times.length===1?times[0][1].padStart(2,'0')+':'+times[0][2]:null,requiresReview:true});
  }
 }
 return hints;
}
export async function appointmentSuggestions(branch:string,q:any={}){
 const {page,pageSize}=paging(q),predicate=Prisma.sql`d.branch_id=${branch}::uuid AND d.active AND nullif(d.data->>'Y','') IS NULL
  AND concat_ws(' ',d.data->>'AL',d.data->>'AD',d.data->>'BJ',d.data->>'AP',d.data->>'BI') ~* 'agend|entrega programada'
  AND NOT EXISTS(SELECT 1 FROM ssa_appointment_documents ad JOIN ssa_appointments a ON a.id=ad.appointment_id WHERE ad.document_id=d.id AND a.status NOT IN ('cancelled','delivered'))`;
 const [rows,[count]]=await Promise.all([
  db.$queryRaw<any[]>(Prisma.sql`SELECT d.id,d.data FROM logistics_documents d WHERE ${predicate} ORDER BY d.reference_at DESC,d.id LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}`),
  db.$queryRaw<{total:number}[]>(Prisma.sql`SELECT count(*)::int total FROM logistics_documents d WHERE ${predicate}`)]);
 return {items:rows.map(({id,data})=>({id,number:data.E,type:data.G,customer:data.N||'',branch:data.AE,volumes:data.AI,hints:extractAppointmentHints(data)})),total:count.total,page,pageSize};
}
