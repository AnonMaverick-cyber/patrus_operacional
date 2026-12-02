import { Body, Controller, ForbiddenException, Get, Headers, Param, Patch, Post, Query, Req, Res, ServiceUnavailableException } from '@nestjs/common';
import { Response } from 'express';
import { db } from '../db';
import { can } from '../access';
import { towerAccess } from './security';
import { changeDock,unloading,yard } from './yard';
import { appointments,assignees,linkPallet,overridePriority,palletLinks,saveAppointment,treat,treatments } from './care';
import { manualMatch,positions,towerSync,tracking } from './tracking-service';
import {appointmentSuggestions} from './appointment-suggestions';
import {reserveDock,cancelReservation,reorderQueue} from './dock-planning';

function permitted(req:any,permission:string,roles:string[]) {
  const actor=towerAccess(req,'create');
  const granted=actor.permissions?.['operational:'+permission];
  if(actor.role!=='SUPERADMIN' && (granted===false || (!roles.includes(actor.role) && granted!==true)))
    throw new ForbiddenException('O perfil não possui autorização para esta atividade.');
  return actor;
}
const supervisors=['ADMIN','SUPERVISOR'];
const operators=[...supervisors,'OPERATOR'];
const schedulers=[...operators,'SCHEDULER'];
const handlers=[...operators,'DISTRIBUTION','SCHEDULER'];
const checkers=[...supervisors,'CHECKER'];
export async function lastEvent(branch:string) {
  const [latest]=await db.$queryRaw<{cursor:string}[]>`SELECT concat(
    (SELECT coalesce(max(seq),0) FROM ssa_events WHERE branch_id=${branch}::uuid),':',
    (SELECT md5(coalesce(string_agg(id::text||status,',' ORDER BY "createdAt" DESC,id),'')) FROM (SELECT id,status,"createdAt" FROM apisul_tracking_history WHERE "branchId"=${branch}::uuid ORDER BY "createdAt" DESC,id LIMIT 2) tracking),':',
    (SELECT md5(coalesce(string_agg(id::text||status||updated_at::text,',' ORDER BY created_at DESC,id),'')) FROM (SELECT id,status,updated_at,created_at FROM data_import_batches WHERE branch_id=${branch}::uuid ORDER BY created_at DESC,id LIMIT 2) imports),':',
    (SELECT md5(coalesce(string_agg(id::text||status,',' ORDER BY published_at DESC,id),'')) FROM (SELECT id,status,published_at FROM data_import_batches WHERE branch_id=${branch}::uuid AND published_at IS NOT NULL ORDER BY published_at DESC,id LIMIT 2) publication)
    ) AS cursor`;
  return latest.cursor;
}

type CursorListener = (cursor: string | null) => void;
const branchStreams = new Map<string, {
  listeners: Set<CursorListener>; timer: ReturnType<typeof setInterval>; cursor?: string;
}>();

function subscribe(branch: string, listener: CursorListener) {
  let stream = branchStreams.get(branch);
  if (!stream) {
    const listeners = new Set<CursorListener>();
    let busy = false;
    const refresh = async () => {
      if (busy || !listeners.size) return;
      busy = true;
      try {
        const cursor = await lastEvent(branch);
        if (current.cursor !== cursor) {
          current.cursor = cursor;
          for (const notify of listeners) notify(cursor);
        }
      } catch {
        for (const notify of listeners) notify(null);
      } finally { busy = false; }
    };
    const timer = setInterval(() => void refresh(), 800);
    timer.unref();
    const current = { listeners, timer, cursor: undefined as string | undefined };
    stream = current;
    branchStreams.set(branch, current);
    queueMicrotask(() => void refresh());
  }
  const current = stream;
  current.listeners.add(listener);
  if (current.cursor) listener(current.cursor);
  return () => {
    current.listeners.delete(listener);
    if (!current.listeners.size) {
      clearInterval(current.timer);
      branchStreams.delete(branch);
    }
  };
}
@Controller('ssa')
export class SsaOperationsController {
  @Get('yard') yard(@Req() r:any){return yard(towerAccess(r));}
  @Post('yard/queue') queue(@Req() r:any,@Body() p:unknown){return reorderQueue(permitted(r,'approve',supervisors),p);}
  @Post('docks/reservations') reserve(@Req() r:any,@Body() p:unknown){return reserveDock(permitted(r,'approve',supervisors),p);}
  @Post('docks/reservations/:id/cancel') cancelReserve(@Req() r:any,@Param('id') id:string,@Body() p:unknown){return cancelReservation(permitted(r,'approve',supervisors),id,p);}
  @Post('docks') dock(@Req() r:any,@Body() p:unknown){return changeDock(permitted(r,'approve',supervisors),p);}
  @Patch('docks/:id') editDock(@Req() r:any,@Body() p:unknown,@Param('id') id:string){return changeDock(permitted(r,'approve',supervisors),p,id);}
  @Post('unloading') unload(@Req() r:any,@Body() p:any,@Headers('idempotency-key') key:string){
    const user=p?.action==='arrive'?permitted(r,'arrive',[...operators,'CHECKER']):permitted(r,'unload',checkers);
    return unloading(user,p,key,can(user,'operational','approve'));
  }
  @Get('appointments') calendar(@Req() r:any,@Query() q:any){return appointments(towerAccess(r),q);}
  @Get('appointment-suggestions') suggestions(@Req() r:any,@Query() q:any){return appointmentSuggestions(permitted(r,'schedule',schedulers).branchId,q);}
  @Post('appointments') add(@Req() r:any,@Body() p:unknown,@Headers('idempotency-key') key:string){return saveAppointment(permitted(r,'schedule',schedulers),p,undefined,key);}
  @Patch('appointments/:id') update(@Req() r:any,@Param('id') id:string,@Body() p:unknown,@Headers('idempotency-key') key:string){return saveAppointment(permitted(r,'schedule',schedulers),p,id,key);}
  @Get('treatments') treatments(@Req() r:any,@Query('documentId') id?:string){return treatments(towerAccess(r),id);}
  @Get('assignees') assignees(@Req() r:any,@Query('q') q?:string){return assignees(permitted(r,'treat',handlers),q);}
  @Post('treatments') treat(@Req() r:any,@Body() p:unknown){return treat(permitted(r,'treat',handlers),p);}
  @Post('priority-overrides') priority(@Req() r:any,@Body() p:unknown){return overridePriority(permitted(r,'approve',supervisors),p);}
  @Get('tracking') tracking(@Req() r:any,@Query() q:any){return tracking(towerAccess(r),q);}
  @Post('tracking/sync') sync(@Req() r:any){return towerSync(towerAccess(r,'import'));}
  @Post('tracking/positions') positions(@Req() r:any,@Body() p:unknown){return positions(towerAccess(r,'import'),p);}
  @Post('tracking/match') match(@Req() r:any,@Body() p:unknown){return manualMatch(permitted(r,'approve',supervisors),p);}
  @Get('trip-pallets') pallets(@Req() r:any,@Query('trip') trip:string){return palletLinks(towerAccess(r),trip);}
  @Post('trip-pallets') link(@Req() r:any,@Body() p:unknown){return linkPallet(permitted(r,'approve',supervisors),p);}

  @Get('events') async events(@Req() r:any,@Res() res:Response){
    const actor=towerAccess(r);
    if(process.env.UNLOADING_REALTIME_ENABLED==='false')throw new ServiceUnavailableException('Atualização em tempo real desativada.');
    let cursor = typeof r.headers?.['last-event-id'] === 'string' ? r.headers['last-event-id'] : '';
    let resolveInitial!: () => void;
    const initial = new Promise<void>(resolve => { resolveInitial = resolve; });
    res.set({'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no'});
    res.flushHeaders();
    const unsubscribe = subscribe(actor.branchId, next => {
      resolveInitial();
      if (res.destroyed || res.writableEnded) return;
      if (!next || +r.session.expiresAt <= Date.now() || res.writableNeedDrain) { res.end(); return; }
      const previous = cursor.split(':');
      const scopes = next.split(':').flatMap((part, i) =>
        cursor && part !== previous[i] ? [['operations', 'tracking', 'imports', 'publication'][i]] : []);
      cursor = next;
      res.write('id: '+cursor+'\nevent: update\ndata: '+JSON.stringify({ scopes })+'\n\n');
    });
    let busy=false;
    const timer=setInterval(async()=>{
      if(busy||res.destroyed)return;
      busy=true;
      try{
        if(+r.session.expiresAt<=Date.now()){res.end();return;}
        const [session, branch] = await Promise.all([
          db.session.findUnique({where:{id:r.session.id},include:{user:{include:{
            branches:{where:{branchId:actor.branchId}},
          }}}}),
          db.branch.findUnique({where:{id:actor.branchId},select:{active:true,code:true}}),
        ]);
        if(!session || +session.expiresAt <= Date.now() || !session.user.active || session.user.mustChangePassword ||
          (session.branchId||session.user.branchId)!==actor.branchId || !branch?.active || branch.code!=='SSA' ||
          (session.user.role!=='SUPERADMIN' && session.user.branchId!==actor.branchId && !session.user.branches.length) ||
          !can(session.user,'operational')){res.end();return;}
        if(!res.destroyed&&!res.writableEnded)res.write(': keepalive\n\n');
      }catch{res.end();}finally{busy=false;}
    },12000);
    timer.unref();
    res.once('close',()=>{clearInterval(timer);unsubscribe();resolveInitial();});
    await initial;
  }
}

