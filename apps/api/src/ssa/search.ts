import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { Actor, authorize, can } from '../access';
import { db } from '../db';
import { parse } from '../validation';

type Result = {kind:string; title:string; subtitle:string; path:string};
export async function operationalSearch(actor:Actor,query:unknown) {
  authorize(actor,'operational');
  return globalSearch(actor,query,true);
}
export async function globalSearch(actor:Actor,query:unknown,includeLogistics:boolean){
  const q=parse(z.string().trim().min(2).max(120),query);
  const term=q.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const partial=term.length>=3;
  const plate=/^[a-z]{3}[- ]?[0-9][a-z0-9][0-9]{2}$/i.test(q)?q.replace(/[- ]/g,'').toUpperCase():null;
  const root='/operacional/';
  const privileged=['ADMIN','SUPERADMIN','SUPERVISOR'].includes(actor.role);
  const tasks:Promise<Result[]>[]=[];
  if(includeLogistics){
  const parties=privileged?Prisma.sql`,data->>'I',data->>'L',data->>'N',data->>'P',data->>'J',data->>'M',data->>'O',data->>'Q'`:Prisma.empty;
  tasks.push(db.$queryRaw<any[]>(Prisma.sql`SELECT id,data->>'E' number,data->>'G' type,data->>'N' customer,data->>'AJ' invoice
    FROM logistics_documents WHERE branch_id=${actor.branchId}::uuid AND active
    AND (data->>'E'=${q} OR access_key=${q} OR id IN(SELECT document_id FROM logistics_document_invoices WHERE invoice_number=${q}) OR
     (${partial} AND position(${term} IN ssa_search_text(concat_ws(' ', data->>'E',data->>'G',access_key,data->>'AJ',
       data->>'C',data->>'AE',data->>'U',data->>'S',data->>'R',data->>'AL'${parties})))>0))
    ORDER BY (data->>'E'=${q} OR access_key=${q}) DESC NULLS LAST,data->>'E',id LIMIT 20`).then(rows=>rows.map(r=>({kind:'document',title:[r.type,r.number].filter(Boolean).join(' '),subtitle:privileged?[r.customer,r.invoice?'NF '+r.invoice:''].filter(Boolean).join(' · '):'Documento logístico',path:root+'documentos/'+r.id}))));
  tasks.push(db.$queryRaw<any[]>(Prisma.sql`SELECT trip FROM (
      SELECT DISTINCT trim(data->>'BB') trip FROM logistics_documents WHERE branch_id=${actor.branchId}::uuid AND active
      AND (trim(data->>'BB')=${q} OR
        ${plate?Prisma.sql`ssa_search_plate(data->>'BC')=${plate} OR ssa_search_plate(data->>'BG')=${plate} OR ssa_search_plate(data->>'BH')=${plate} OR`:Prisma.empty}
        (${partial} AND position(${term} IN ssa_search_text(concat_ws(' ',data->>'BB',data->>'BC',data->>'BG',data->>'BH',data->>'BD')))>0))
      UNION SELECT trip FROM ssa_unloading WHERE branch_id=${actor.branchId}::uuid AND (trip=${q} OR (${partial} AND position(${term} IN lower(trip))>0))
    ) t WHERE nullif(trip,'') IS NOT NULL ORDER BY trip LIMIT 12`).then(rows=>rows.map(r=>({kind:'trip',title:r.trip,subtitle:'Viagem · fonte Benner ou operação física',path:root+'viagens/'+encodeURIComponent(r.trip)}))));
  }
  const b=actor.branchId;
  if(can(actor,'drivers'))tasks.push(db.$queryRaw<{name:string}[]>`SELECT name FROM drivers WHERE "branchId"=${b}::uuid
   AND (lower(registration)=${term} OR ssa_search_text(name)=${term} OR (${partial} AND position(${term} IN ssa_search_text(name))>0))
   ORDER BY name LIMIT 8`.then(rows=>rows.map(r=>({kind:'driver',title:r.name,subtitle:'Motorista cadastrado',path:'/drivers?q='+encodeURIComponent(r.name)}))));
  if(can(actor,'vehicles'))tasks.push(db.$queryRaw<{plate:string}[]>`SELECT plate FROM vehicles WHERE "branchId"=${b}::uuid
    AND (plate=${plate||q.toUpperCase()} OR (${partial} AND position(ssa_search_plate(${q}) IN ssa_search_plate(plate))>0 AND ssa_search_plate(${q})<>''))
    ORDER BY plate LIMIT 8`.then(rows=>rows.map(r=>({kind:'vehicle',title:r.plate,subtitle:'Veículo cadastrado',path:'/vehicles?q='+encodeURIComponent(r.plate)}))));
  if(can(actor,'jacks'))tasks.push(db.$queryRaw<{id:string;code:string;asset:string}[]>`SELECT id,code,asset FROM pallet_jacks WHERE "branchId"=${b}::uuid
   AND (lower(code)=${term} OR lower(asset)=${term} OR (${partial} AND position(${term} IN lower(concat_ws(' ',code,asset)))>0))
   ORDER BY code LIMIT 8`.then(rows=>rows.map(r=>({kind:'equipment',title:r.code,subtitle:r.asset||'Paleteira',path:'/jacks?equipment='+r.id}))));
  if(can(actor,'branches'))tasks.push(db.$queryRaw<{code:string;name:string}[]>`SELECT code,name FROM branches WHERE id=${b}::uuid
   AND (lower(code)=${term} OR (${partial} AND position(${term} IN ssa_search_text(name))>0))`.then(rows=>rows.map(r=>({kind:'branch',title:r.code+' — '+r.name,subtitle:'Filial da sessão',path:'/branches?q='+encodeURIComponent(r.code)}))));
  const rows=(await Promise.all(tasks)).flat();
  return {items:rows.slice(0,50),total:Math.min(rows.length,50),limited:rows.length>50};
}
