import { Body, Controller, ForbiddenException, Get, Headers, NotFoundException, Param, Post, Query, Req } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { Actor, authorize, can } from './access';
import { db, Tx } from './db';
import { audit, critical } from './ledger';
import { ensure, parse } from './validation';

const sql=Prisma.sql;
const number=z.string().trim().min(1).max(160);
const quantity=z.number().int().min(1).max(1000000);
const day=z.iso.date();
const movement=z.discriminatedUnion('kind',[
  z.object({kind:z.literal('MIXED'),driverId:z.uuid(),trip:number,quantity}).strict(),
  z.object({kind:z.literal('TRANSFER'),originId:z.uuid(),destinationId:z.uuid(),trip:number,trailer:number,date:day,rps:number,quantity}).strict(),
]);
const filters=z.object({kind:z.enum(['MIXED','TRANSFER']).optional(),q:z.string().trim().max(180).optional(),
  direction:z.enum(['sent','received']).optional(),outstanding:z.enum(['0','1']).optional(),
  status:z.enum(['WAITING','PENDING','PARTIAL','SETTLED','TRANSFERRED','UNVERIFIED','CANCELLED','REVERSED']).optional(),
  from:day.optional(),to:day.optional(),driverId:z.uuid().optional(),page:z.coerce.number().int().positive().max(1000000).default(1),
  pageSize:z.coerce.number().int().min(1).max(100).default(30)});
function scope(actor:Actor){
  authorize(actor,'pallets');
  return sql`(("originId"=${actor.branchId}::uuid OR "destinationId"=${actor.branchId}::uuid)
    AND ((kind='TRANSFER' AND ${can(actor,'transfers')}) OR (kind='MIXED' AND ${can(actor,'dispatches')})))`;
}
function conditions(actor:Actor,q:z.infer<typeof filters>){
  const where=[scope(actor)];
  if(q.kind)where.push(sql`kind=${q.kind}`);
  if(q.direction)where.push(q.direction==='sent'?sql`kind='TRANSFER' AND "originId"=${actor.branchId}::uuid`:sql`kind='TRANSFER' AND "destinationId"=${actor.branchId}::uuid`);
  if(q.outstanding==='1')where.push(sql`pending>0 AND status NOT IN ('CANCELLED','REVERSED')`);
  if(q.status)where.push(sql`status=${q.status}`);
  if(q.driverId)where.push(sql`"driverId"=${q.driverId}::uuid`);
  if(q.from)where.push(sql`date>=${q.from+'T00:00:00-03:00'}::timestamptz`);
  if(q.to)where.push(sql`date<${q.to+'T00:00:00-03:00'}::timestamptz+interval '1 day'`);
  if(q.q)where.push(sql`position(lower(${q.q}) IN lower(concat_ws(' ',trip,driver,trailer,rps,origin,destination)))>0`);
  return Prisma.join(where,' AND ');
}
export async function createPalletTrip(actor:Actor,input:unknown,key:string){
  authorize(actor,'pallets'); const p=parse(movement,input);
  authorize(actor,p.kind==='MIXED'?'dispatches':'transfers','create');
  const origin=p.kind==='MIXED'?actor.branchId:p.originId;
  if(p.kind==='TRANSFER'&&actor.branchId!==p.originId&&actor.branchId!==p.destinationId)throw new ForbiddenException('Selecione a filial da sessão como remetente ou destinatária.');
  return critical(actor,key,{action:'pallet-trip-create',branch:actor.branchId,p},async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${origin}),hashtext(upper(${p.trip})))`;
    const [existing]=await tx.$queryRaw<{id:string}[]>`SELECT id FROM pallet_trip_register WHERE "originId"=${origin}::uuid AND upper(trim(trip))=upper(${p.trip}) AND status NOT IN ('CANCELLED','REVERSED') LIMIT 1`;
    ensure(!existing,'Viagem já registrada pela filial remetente.');
    if(p.kind==='MIXED'){
      ensure(await tx.driver.findFirst({where:{id:p.driverId,branchId:actor.branchId,active:true}}),'Motorista indisponível nesta filial.');
    }else{
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${origin}),hashtext('RPS:'||upper(${p.rps})))`;
      ensure(p.originId!==p.destinationId,'Informe duas filiais distintas.');
      ensure(await tx.branch.count({where:{id:{in:[p.originId,p.destinationId]},active:true}})===2,'Filial inativa ou desconhecida.');
      const [rps]=await tx.$queryRaw<any[]>`SELECT id FROM pallet_trip_register WHERE "originId"=${origin}::uuid AND kind='TRANSFER' AND upper(trim(rps))=upper(${p.rps}) LIMIT 1`;
      ensure(!rps,'RPS já registrada na filial remetente.');
    }
    const [row]=await tx.$queryRaw<{id:string}[]>`INSERT INTO pallet_trip_issues(kind,trip,origin_id,destination_id,driver_id,trailer,rps,quantity,issued_at,user_id)
      VALUES (${p.kind},${p.trip},${origin}::uuid,${p.kind==='TRANSFER'?p.destinationId:null}::uuid,${p.kind==='MIXED'?p.driverId:null}::uuid,
        ${p.kind==='TRANSFER'?p.trailer:null},${p.kind==='TRANSFER'?p.rps:null},${p.quantity},coalesce(${p.kind==='TRANSFER'?p.date+'T00:00:00-03:00':null}::timestamptz,clock_timestamp()),${actor.id}::uuid)
      ON CONFLICT DO NOTHING RETURNING id`;
    ensure(row,'Viagem ou RPS já registrada.');
    await audit(tx,actor,'TRIP_ISSUED','pallets',row.id,p);return row;
  });
}
export async function listPalletTrips(actor:Actor,query:unknown={}){
 const q=parse(filters,query),where=conditions(actor,q);
 const [rows,[total]]=await Promise.all([
  db.$queryRaw<any[]>(sql`SELECT * FROM pallet_trip_register WHERE ${where} ORDER BY date DESC,id LIMIT ${q.pageSize} OFFSET ${(q.page-1)*q.pageSize}`),
  db.$queryRaw<{n:number}[]>(sql`SELECT count(*)::int n FROM pallet_trip_register WHERE ${where}`)
 ]);
 return {rows,total:total.n,page:q.page,pageSize:q.pageSize};
}
export async function palletTripDashboard(actor:Actor,query:unknown={}){
 const q=parse(filters,query),where=conditions(actor,q);
 const [r]=await db.$queryRaw<any[]>(sql`SELECT count(*) FILTER(WHERE kind='MIXED')::int AS "mixedTrips",
    count(*) FILTER(WHERE kind='TRANSFER')::int AS "transferTrips",
    count(*) FILTER(WHERE kind='TRANSFER' AND "originId"=${actor.branchId}::uuid)::int AS "sentTransfers",
    count(*) FILTER(WHERE kind='TRANSFER' AND "destinationId"=${actor.branchId}::uuid)::int AS "receivedTransfers",
    coalesce(sum(pending),0)::float8 AS "pendingPallets",count(DISTINCT "driverId") FILTER(WHERE pending>0)::int AS "pendingDrivers",
    count(*) FILTER(WHERE status IN ('WAITING','PENDING','PARTIAL') AND kind='MIXED')::int AS "awaitingTrips",
    count(*) FILTER(WHERE status='SETTLED')::int AS "settledTrips",count(*) FILTER(WHERE status='PARTIAL')::int AS "partialTrips",
    coalesce(sum(quantity),0)::float8 AS "issuedPallets",coalesce(sum(returned),0)::float8 AS "returnedPallets"
    FROM pallet_trip_register WHERE ${where} AND status NOT IN ('REVERSED','CANCELLED')`);
 return r;
}
async function findTrip(client:Tx,actor:Actor,id:string){
 const [trip]=await client.$queryRaw<any[]>(sql`SELECT * FROM pallet_trip_register WHERE id=${parse(z.uuid(),id)}::uuid AND ${scope(actor)}`);
 if(!trip)throw new NotFoundException('Viagem não encontrada nesta filial.');return trip;
}
export async function palletTripDetail(actor:Actor,id:string){
 const trip=await findTrip(db,actor,id);
 const returns=await db.$queryRaw<any[]>`SELECT * FROM (
   SELECT a.id,a.recorded_at AS date,a.quantity,a.note,u.name AS "userName" FROM pallet_trip_accountings a JOIN users u ON u.id=a.user_id
   WHERE a.issue_id=${id}::uuid OR a.dispatch_id=${id}::uuid OR a.transfer_id=${id}::uuid
   UNION ALL SELECT r.id,coalesce(r."receivedAt",r.date) AT TIME ZONE 'UTC' AS date,sum(x.good+x.damaged)::int AS quantity,r.notes,u.name
   FROM pallet_return_allocations x JOIN pallet_returns r ON r.id=x."returnId" JOIN pallet_obligations o ON o.id=x."obligationId" JOIN users u ON u.id=r."userId"
   WHERE o."documentId"=${id}::uuid AND r.status='RECEIVED' GROUP BY r.id,u.name
 ) measured ORDER BY date DESC,id`;
 return {trip,returns};
}
export async function returnPallets(actor:Actor,id:string,input:unknown,key:string){
  authorize(actor,'returns','create');parse(z.uuid(),id);
  const p=parse(z.object({quantity:z.number().int().min(0).max(1000000),note:z.string().trim().max(1000).default('')}).strict(),input);
  return critical(actor,key,{action:'pallet-trip-return',branch:actor.branchId,id,p},async tx=>{
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pallet-trip-return'),hashtext(${id}))`;
    const trip=await findTrip(tx,actor,id);
    ensure(!trip.legacy,'Registre a devolução em Retorno de paletes, informando a conferência física e a qualidade.');
    if(trip.originId!==actor.branchId)throw new ForbiddenException('Registre a prestação na filial de origem.');
    ensure(['WAITING','PENDING','PARTIAL'].includes(trip.status)&&trip.pending>0,'A viagem não possui pendência disponível para devolução.');
    ensure(p.quantity<=trip.pending,'Quantidade excede o saldo pendente.');
    const [receipt]=await tx.$queryRaw<{id:string}[]>`INSERT INTO pallet_trip_accountings(issue_id,quantity,note,user_id)
      VALUES(${id}::uuid,${p.quantity},${p.note},${actor.id}::uuid) RETURNING id`;
    const changed=await tx.$executeRaw`UPDATE pallet_trip_issues SET returned=returned+${p.quantity},accounted=true
      WHERE id=${id}::uuid AND kind='MIXED' AND returned+${p.quantity}<=quantity`;
    ensure(changed===1,'Saldo atualizado por outro operador.');
    await audit(tx,actor,'TRIP_RETURN','pallets',id,{receiptId:receipt.id,quantity:p.quantity,pending:trip.pending-p.quantity,note:p.note});
    return {id};
  });
}
export async function palletDriverLookup(actor:Actor,trip:string){
  authorize(actor,'dispatches','create');const ref=parse(number,trip);
  if(!can(actor,'operational')||!can(actor,'drivers'))return {driverId:null,driver:null};
  const [match]=await db.$queryRaw<any[]>`WITH candidates AS (
    SELECT DISTINCT trim(data->>'BD') AS name FROM logistics_documents WHERE branch_id=${actor.branchId}::uuid
    AND active AND NOT missing AND trim(data->>'BB')=${ref} AND nullif(trim(data->>'BD'),'') IS NOT NULL)
    SELECT d.id AS "driverId",d.name AS driver FROM candidates c JOIN drivers d ON lower(trim(d.name))=lower(c.name)
    WHERE d.active AND d."branchId"=${actor.branchId}::uuid AND (SELECT count(*) FROM candidates)=1
    AND (SELECT count(*) FROM drivers d2 WHERE d2.active AND d2."branchId"=d."branchId" AND lower(trim(d2.name))=lower(c.name))=1`;
  return match||{driverId:null,driver:null};
}
@Controller('pallet-trips')
export class PalletTripsController {
 @Get('dashboard') dashboard(@Req() r:any,@Query() q:any){return palletTripDashboard(r.actor,q);}
 @Get('driver-lookup') driver(@Req() r:any,@Query('trip') trip:string){return palletDriverLookup(r.actor,trip);}
 @Get() list(@Req() r:any,@Query() q:any){return listPalletTrips(r.actor,q);}
 @Get(':id') detail(@Req() r:any,@Param('id') id:string){return palletTripDetail(r.actor,id);}
 @Post() create(@Req() r:any,@Body() p:unknown,@Headers('idempotency-key') key:string){return createPalletTrip(r.actor,p,key);}
 @Post(':id/returns') receive(@Req() r:any,@Param('id') id:string,@Body() p:unknown,@Headers('idempotency-key') key:string){return returnPallets(r.actor,id,p,key);}
}
