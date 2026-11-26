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
    (SELECT md5(coalesce(string_agg(id::text||status||updated_at::text,',' ORDER BY created_at DESC,id),'')) FROM (SELECT id,status,updated_at,created_at FROM data_import_batches WHERE branch_id=${branch}::uuid ORDER BY created_at DESC,id LIMIT 2) imports)
    ) AS cursor`;
  return latest.cursor;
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
    let cursor=await lastEvent(actor.branchId);
    res.set({'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no'});
    res.flushHeaders(); res.write('id: '+cursor+'\nevent: update\ndata: {}\n\n');
    let busy=false,ticks=0;
    const timer=setInterval(async()=>{
      if(busy||res.destroyed)return;
      busy=true;
      try{
        if(+r.session.expiresAt<=Date.now()){res.end();return;}
        if(++ticks%15===0){
          const session=await db.session.findUnique({where:{id:r.session.id},include:{user:true}});
          if(!session||!session.user.active||session.user.mustChangePassword || (session.branchId||session.user.branchId)!==actor.branchId||
             session.user.role==='MONITOR'||!can(session.user,'operational')){res.end();return;}
          res.write(': keepalive\n\n');
        }
        const next=await lastEvent(actor.branchId);
        if(next!==cursor&&!res.destroyed){cursor=next;res.write('id: '+next+'\nevent: update\ndata: {}\n\n');}
      }catch{res.end();}finally{busy=false;}
    },800);
    res.once('close',()=>clearInterval(timer));
  }
}

