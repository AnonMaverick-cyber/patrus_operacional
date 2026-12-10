import { Body, Controller, ExecutionContext, ForbiddenException, Get, Injectable, Param, Patch, Post, Query,
  Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { parse } from '../validation';
import { towerAccess } from './security';
import { paging } from './deadlines';
import { clientDetails, exportClients, listClients, writeClient, restoreClient } from './scheduling-clients';
import { applyClients, clientBatch, parseClientRows, previewClients, readClientWorkbook, schedulingUploadLimit } from './scheduling-clients-import';

type Request = Parameters<typeof towerAccess>[0];
function admin(req:Request,action:string) {
  const actor = towerAccess(req,action);
  if (!['SUPERADMIN','ADMIN'].includes(actor.role)) throw new ForbiddenException('Cadastro restrito à administração da filial.');
  return actor;
}
@Injectable()
class SchedulingClientsUploadGuard {
  canActivate(context:ExecutionContext) {
    admin(context.switchToHttp().getRequest(),'import');
    return true;
  }
}

@Controller('ssa/scheduling-clients')
export class SchedulingClientsController {
  @Get() list(@Req() req:Request,@Query() q:Record<string,unknown>) {
    return listClients(towerAccess(req).branchId,q);
  }
  @Post() create(@Req() req:Request,@Body() input:unknown) {
    return writeClient(admin(req,'create'),input);
  }
  @Post('export') async export(@Req() req:Request,@Body() q:Record<string,unknown>,@Res() res:Response) {
    const data = await exportClients(towerAccess(req,'export'),q);
    return res.attachment('clientes-agendados.xlsx').send(data);
  }
  @Post('imports/preview')
  @UseGuards(SchedulingClientsUploadGuard)
  @UseInterceptors(FileInterceptor('file',{limits:{fileSize:schedulingUploadLimit,files:1,fields:0}}))
  async preview(@Req() req:Request,@UploadedFile() file:Express.Multer.File) {
    const actor = admin(req,'import');
    const candidates = await readClientWorkbook(file);
    return previewClients(actor,file.originalname,candidates);
  }
  @Post('imports/paste') async paste(@Req() req:Request,@Body() input:unknown) {
    const actor = admin(req,'import');
    const {text} = parse(z.object({text:z.string().min(1).max(1024*1024)}).strict(),input);
    const candidates = await parseClientRows(text.split(/\r?\n/).map((line,i)=>({row:i+1,cells:line.split('\t')})));
    return previewClients(actor,'Colagem',candidates);
  }
  @Get('imports') async imports(@Req() req:Request,@Query() q:Record<string,unknown>) {
    const actor = admin(req,'import');
    const {page,pageSize} = paging(q);
    const filter = {branch:actor.branchId,actor:actor.id};
    const [items,[{total}]] = await Promise.all([
      db.$queryRaw`SELECT id,filename,created_at,applied_at,jsonb_array_length(rows) AS total,cardinality(selected) AS applied
        FROM ssa_scheduling_clients_imports WHERE branch_id=${filter.branch}::uuid AND actor_id=${filter.actor}::uuid
        ORDER BY created_at DESC,id LIMIT ${pageSize} OFFSET ${(page-1)*pageSize}`,
      db.$queryRaw<{total:number}[]>`SELECT count(*)::int total FROM ssa_scheduling_clients_imports WHERE branch_id=${filter.branch}::uuid AND actor_id=${filter.actor}::uuid`,
    ]);
    return {items,total,page,pageSize};
  }
  @Get('imports/:id') batch(@Req() req:Request,@Param('id') id:string,@Query() q:Record<string,unknown>) {
    return clientBatch(admin(req,'import'),id,q);
  }
  @Post('imports/:id/apply') apply(@Req() req:Request,@Param('id') id:string,@Body() input:unknown) {
    return applyClients(admin(req,'import'),id,input);
  }
  @Get(':id') details(@Req() req:Request,@Param('id') id:string,@Query() q:Record<string,unknown>) {
    return clientDetails(towerAccess(req).branchId,id,q);
  }
  @Post(':id/restore') restore(@Req() req:Request,@Param('id') id:string,@Body() input:unknown) {
    return restoreClient(admin(req,'edit'),id,input);
  }
  @Patch(':id') edit(@Req() req:Request,@Param('id') id:string,@Body() input:unknown) {
    return writeClient(admin(req,'edit'),input,id);
  }
}
