import {z} from 'zod';
import {Actor} from '../access';
import {transaction} from '../db';
import {ensure,parse} from '../validation';
import {recordEvent,requireTrip,tripField} from './yard';
export async function reserveDock(a:Actor,input:unknown){
 const p=parse(z.object({dockId:z.uuid(),trip:tripField,note:z.string().trim().min(5).max(1000)}),input);
 return transaction(async tx=>{
  await requireTrip(tx,a.branchId,p.trip);
  const [dock]=await tx.$queryRaw<any[]>`SELECT * FROM ssa_docks WHERE branch_id=${a.branchId}::uuid AND id=${p.dockId}::uuid FOR UPDATE`;
  ensure(dock?.status==='available','Doca indisponível para reserva.');
  const [busy]=await tx.$queryRaw<any[]>`SELECT EXISTS(SELECT FROM ssa_unloading WHERE dock_id=${p.dockId}::uuid AND status<>'released') OR EXISTS(SELECT FROM ssa_dock_reservations WHERE ended_at IS NULL AND (dock_id=${p.dockId}::uuid OR (branch_id=${a.branchId}::uuid AND trip=${p.trip}))) busy`;
  ensure(!busy.busy,'Doca ou viagem já ocupada ou reservada.');
  const [session]=await tx.$queryRaw<any[]>`SELECT status FROM ssa_unloading WHERE branch_id=${a.branchId}::uuid AND trip=${p.trip}`;
  ensure(!session||session.status==='arrived','A viagem já possui uma operação atribuída.');
  const [r]=await tx.$queryRaw<{id:string}[]>`INSERT INTO ssa_dock_reservations(branch_id,dock_id,trip,note,user_id) VALUES(${a.branchId}::uuid,${p.dockId}::uuid,${p.trip},${p.note},${a.id}::uuid) RETURNING id`;
  await recordEvent(tx,a,'dock_reserved',{id:r.id,...p},p.trip);return r;
 });
}
export async function cancelReservation(a:Actor,id:string,input:unknown){
 parse(z.uuid(),id);const {note}=parse(z.object({note:z.string().trim().min(5).max(1000)}),input);
 return transaction(async tx=>{
  const [r]=await tx.$queryRaw<any[]>`UPDATE ssa_dock_reservations SET ended_at=clock_timestamp(),end_reason=${note} WHERE id=${id}::uuid AND branch_id=${a.branchId}::uuid AND ended_at IS NULL RETURNING trip,dock_id`;
  ensure(r,'Reserva ativa não encontrada.');await recordEvent(tx,a,'dock_reservation_cancelled',{id,note,dockId:r.dock_id},r.trip);return {ok:true};
 });
}
export async function reorderQueue(a:Actor,input:unknown){
 const p=parse(z.object({trips:z.array(tripField).max(1000).refine(x=>new Set(x).size===x.length,'Viagens repetidas.'),note:z.string().trim().min(5).max(1000)}),input);
 return transaction(async tx=>{
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtext('ssa-yard-queue'),hashtext(${a.branchId}))`;
  const rows=await tx.$queryRaw<{trip:string}[]>`SELECT trip FROM ssa_unloading WHERE branch_id=${a.branchId}::uuid AND status='arrived' ORDER BY trip FOR UPDATE`;
  ensure(rows.length===p.trips.length&&rows.every(r=>p.trips.includes(r.trip)),'A fila mudou. Atualize e reordene todas as viagens aguardando doca.');
  await tx.$executeRaw`DELETE FROM ssa_yard_queue WHERE branch_id=${a.branchId}::uuid`;
  for(let i=0;i<p.trips.length;i++)await tx.$executeRaw`INSERT INTO ssa_yard_queue(branch_id,trip,position,note,user_id) VALUES(${a.branchId}::uuid,${p.trips[i]},${i+1},${p.note},${a.id}::uuid)`;
  await recordEvent(tx,a,'yard_queue_reordered',p);return {ok:true};
 });
}
