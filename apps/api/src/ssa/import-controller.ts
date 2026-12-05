import {unshippedPolicy,saveUnshippedPolicy,policySchema} from './unshipped-policy';
import {unshippedCases} from './unshipped-cases';
import {
  Controller,
  Get,
  Post,
  Req,
  Param,
  Body,
  UploadedFile,
  UseInterceptors,
  ForbiddenException,
  ConflictException,
  OnModuleInit,
  OnModuleDestroy,
  UseGuards,
  CanActivate,
  ExecutionContext,
  Injectable,
  Res,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { mkdir } from 'node:fs';
import { bulkUnshippedActions,configureStaleHours,aliasSettings,setUnshippedAlias,stageUnshipped,publishUnshipped,readUnshipped,unshippedDetail,recordUnshippedAction } from './unshipped-service';
import { readFile,rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {Response} from 'express';
import { workbookModified } from './import-xlsx';
import {db} from '../db';
import { parse, uuid, ensure } from '../validation';
import { towerAccess } from './security';
import { importCustomers } from './workspaces';
import {
  batchDetail,
  enqueue,
  listImports,
  processImport,
  purgeImportFiles,
  publishImport,
  restoreImport,
  uploadDirectory,
} from './import-service';

@Injectable()
class UploadPermission implements CanActivate {
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    towerAccess(req, 'import');
    return true;
  }
}
const upload = FileInterceptor('file', {
  storage: diskStorage({
    destination: (_req, _file, cb) =>
      mkdir(uploadDirectory, { recursive: true, mode: 0o700 }, (e) => cb(e, uploadDirectory)),
    filename: (_req, _file, cb) => cb(null, 'upload-' + randomUUID()),
  }),
  limits: {
    files: 1,
    fields: 7,
    fileSize: Math.min(512, Number(process.env.SSA_IMPORT_MAX_MB) || 160) * 1024 ** 2,
    fieldSize: 200,
  },
});
const importInput=z.object({
 mode:z.enum(['incremental','full','historical']).default('incremental'),
 referenceAt:z.iso.datetime({offset:true}).optional(),
 fileModified:z.iso.datetime({offset:true}).optional(),
 sheetName:z.string().trim().max(100).optional(),
 confirmFullCoverage:z.enum(['true','false']).optional(),
 coverageFrom:z.iso.date().optional(),
 coverageTo:z.iso.date().optional(),
 reprocess:z.enum(['true','false']).optional(),
}).refine(p=>!p.coverageFrom&&!p.coverageTo||p.mode==='full'&&!!p.coverageFrom&&!!p.coverageTo&&p.coverageFrom<=p.coverageTo,
 'Informe as duas datas da cobertura em ordem, no modo completo.');

@Controller('ssa/imports')
export class SsaImportController implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private busy = false;
  private lastCleanup=0;
  async work() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (await processImport()) { /* Drain queued files without a polling delay. */ }
      if(Date.now()-this.lastCleanup>3600000){
        this.lastCleanup=Date.now();
        await purgeImportFiles();
      }
    } catch {
      console.error('Falha no worker de importação SSA. O lote poderá ser retomado.');
    } finally {
      this.busy = false;
    }
  }
  onModuleInit() {
    void this.work();
    this.timer = setInterval(() => void this.work(), 2000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }
  @Post('unshipped/settings/staleness')
  unshippedStaleness(@Req() req:any,@Body() body:unknown){
    const actor=towerAccess(req,'import');
    if(!['ADMIN','SUPERADMIN'].includes(actor.role))throw new ForbiddenException('Configuração restrita à administração.');
    const {hours}=parse(z.object({hours:z.number().int().min(1).max(8760)}),body);
    return configureStaleHours(actor,hours);
  }
  @Get('unshipped/mapping')
  unshippedMapping(@Req() req:any){return aliasSettings(towerAccess(req,'import').branchId);}
  @Post('unshipped/mapping')
  unshippedAlias(@Req() req:any,@Body() body:unknown){
    const actor=towerAccess(req,'import');
    if(!['ADMIN','SUPERADMIN'].includes(actor.role))throw new ForbiddenException('Configuração restrita à administração.');
    const {source,target}=parse(z.object({source:z.string().trim().min(1).max(160),target:z.string().trim().max(160)}),body);
    return setUnshippedAlias(actor,source,target);
  }
  @Get('unshipped/runs')
  async unshippedRuns(@Req() req:any){
    const actor=towerAccess(req,'import');
    const page=parse(z.coerce.number().int().min(1).max(1000000),req.query.page||1);
    const runs=await db.$queryRaw<any[]>`SELECT (SELECT name FROM users WHERE id=ssa_unshipped_runs.actor_id) AS importer,(SELECT name FROM users WHERE id=ssa_unshipped_runs.published_by) AS publisher,id,filename,received_at,published_at,coverage,report->>'documents' AS documents,
      jsonb_array_length(report->'errors') AS errors FROM ssa_unshipped_runs WHERE branch_id=${actor.branchId}::uuid ORDER BY received_at DESC LIMIT 20 OFFSET ${(page-1)*20}`;
    return {runs};
  }
  @Get('unshipped/runs/:id')
  async unshippedReport(@Req() req:any,@Param('id') run:string){
    const actor=towerAccess(req,'import'),id=parse(uuid,run);
    const [result]=await db.$queryRaw<any[]>`SELECT id,filename,hash,received_at,published_at,coverage,comparison,report FROM ssa_unshipped_runs WHERE branch_id=${actor.branchId}::uuid AND id=${id}::uuid`;
    ensure(result,'Importação não localizada.');return result;
  }
  @Get('unshipped/cases')
  unshippedCases(@Req() req:any){
    const actor=towerAccess(req);
    const tab=parse(z.enum(['overview','treatments','location','audit','history']),req.query.tab||'overview');
    const page=parse(z.coerce.number().int().min(1).max(1000000),req.query.page||1);
    return unshippedCases(actor,tab,page,req.query);
  }
  @Post('unshipped/:id/bulk')
  unshippedBulk(@Req() req:any,@Param('id') id:string,@Body() body:unknown){
    const actor=towerAccess(req,'edit');
    const input=parse(z.object({lines:z.array(z.number().int().positive()).min(1).max(100),state:z.enum(['Em investigação','Em busca física','Aguardando validação','Aguardando retorno de filial']),note:z.string().trim().min(1).max(2000),delegateId:z.string().uuid().or(z.literal('')).optional()}),body);
    return bulkUnshippedActions(actor,parse(uuid,id),input.lines,input.state,input.note,input.delegateId||'');
  }
  @Get('unshipped/policy')
  policy(@Req() req:any){return unshippedPolicy(towerAccess(req));}
  @Post('unshipped/policy')
  configurePolicy(@Req() req:any,@Body() body:unknown){
    const actor=towerAccess(req,'edit');
    if(!['ADMIN','SUPERADMIN'].includes(actor.role))throw new ForbiddenException('Configuração restrita à administração.');
    return saveUnshippedPolicy(actor,parse(policySchema,body));
  }
  @Get('unshipped/team')
  unshippedTeam(@Req() req:any){
    const actor=towerAccess(req,'edit');
    return db.user.findMany({where:{branchId:actor.branchId,active:true},select:{id:true,name:true},orderBy:{name:'asc'}});
  }
  @Get('unshipped/current')
  async unshippedCurrent(@Req() req:any){
    const page=parse(z.coerce.number().int().min(1).max(1000000),req.query.page||1);
    return await readUnshipped(towerAccess(req),String(req.query.q||'').slice(0,150),page,String(req.query.rule||'').slice(0,12),req.query) ?? {id:null};
  }
  @Post('unshipped/preview') @UseGuards(UploadPermission) @UseInterceptors(upload)
  async unshippedPreview(@Req() req:any,@UploadedFile() file:Express.Multer.File){
    ensure(file,'Selecione o XLSX de Não Embarcados.');
    try{
      ensure(/\.xlsx$/i.test(file.originalname)&&file.size>=4&&file.size<=16*1024*1024,'Envie um XLSX de até 16 MB.');
      return await stageUnshipped(towerAccess(req,'import'),file.originalname,await readFile(file.path));
    }finally{await rm(file.path,{force:true});}
  }
  @Post('unshipped/:id/publish')
  unshippedPublish(@Req() req:any,@Param('id') id:string,@Body() body:any){return publishUnshipped(towerAccess(req,'import'),parse(uuid,id),parse(z.string().trim().min(3).max(180),body.coverage));}
  @Get('unshipped/:id/rows/:line')
  unshippedDocument(@Req() req:any,@Param('id') id:string,@Param('line') line:string){
    return unshippedDetail(towerAccess(req),parse(uuid,id),parse(z.coerce.number().int().positive(),line));
  }
  @Post('unshipped/:id/rows/:line/actions')
  unshippedAction(@Req() req:any,@Param('id') id:string,@Param('line') line:string,@Body() body:unknown){
    const actor=towerAccess(req,'edit');
    const input=parse(z.object({rule:z.union([z.literal('DOCUMENT'),z.string().regex(/^AUD\d{3}$/)]),state:z.enum(["Pendente de análise","Em investigação","Em busca física","Localizada","Localizada parcialmente","Não localizada","Aguardando retorno de filial","Aguardando transferência","Aguardando definição de rota","Aguardando regularização sistêmica","Encaminhada para auditoria","Aguardando validação","Resolvida","Reaberta","Em análise","Resolvido","Reaberto","Novo","Justificado","Aguardando conferência física","Aguardando atualização do Benner","Aguardando retorno"]),note:z.string().trim().min(1).max(2000),context:z.object({assessment:z.enum(['','Informação complementar','Necessita validação','Possível divergência','Divergência confirmada','Resolvida']).optional(),confirmedResponsibility:z.string().max(180).optional(),delegateId:z.string().uuid().or(z.literal("")).optional(),scans:z.string().max(8000).optional(),sector:z.string().max(100),priority:z.enum(["Normal","Alta","Urgente"]),reason:z.string().max(180),location:z.string().max(160),located:z.number().int().nonnegative().nullable(),next:z.string().max(300),due:z.string().date().or(z.literal("")),evidence:z.string().max(500)}).optional()}),body);
    return recordUnshippedAction(actor,parse(uuid,id),parse(z.coerce.number().int().positive(),line),input.rule,input.state,input.note,input.context);
  }
  @Post('customers')
  @UseGuards(UploadPermission)
  @UseInterceptors(upload)
  async customers(@Req() req:any,@UploadedFile() file:Express.Multer.File,@Body() body:any){
    towerAccess(req,'import');
    ensure(file,'Selecione a planilha de lojas.');
    try{
      ensure(/\.xls[xm]$/i.test(file.originalname),'Envie o XLSX de lojas ou o XLSM com a aba Cli Agendados.');
      ensure(['true','false'].includes(body.confirm),'Confirme a modalidade da importação.');
      return await importCustomers(req.actor,file.path,file.originalname,body.confirm==='true',body.previewHash);
    }finally{await rm(file.path,{force:true});}
  }
  @Get() list(@Req() req: any) {
    towerAccess(req, 'import');
    return listImports(req.actor.branchId);
  }
  @Get(':id') detail(@Req() req: any, @Param('id') id: string) {
    towerAccess(req, 'import');
    return batchDetail(req.actor.branchId, parse(uuid, id));
  }
  @Get(':id/errors.csv') async errors(@Req() req:any,@Param('id') id:string,@Res() res:Response){
    towerAccess(req,'import');const batchId=parse(uuid,id);await batchDetail(req.actor.branchId,batchId);
    res.type('text/csv; charset=utf-8').attachment('inconsistencias.csv');res.write('\uFEFFLinha;Tipo;Motivo\r\n');
    const escape=(v:unknown)=>'"'+String(v??'').replace(/^(\s*[=+@\-\t\r])/ ,"'$1").replaceAll('"','""')+'"';
    for(let offset=0;;offset+=1000){
      const rows=await db.$queryRaw<any[]>`SELECT row_no,kind,reason FROM data_import_errors WHERE batch_id=${batchId}::uuid ORDER BY row_no,kind LIMIT 1000 OFFSET ${offset}`;
      for(const r of rows)if(!res.write([r.row_no,r.kind,r.reason].map(escape).join(';')+'\r\n'))await new Promise<void>(resolve=>res.once('drain',resolve));
      if(rows.length<1000||res.destroyed)break;
    }res.end();
  }
  @Post('preview')
  @UseGuards(UploadPermission)
  @UseInterceptors(upload)
  async preview(@Req() req: any, @UploadedFile() file: Express.Multer.File, @Body() body: any) {
    return this.receive(req,file,body,false);
  }
  @Post('upload')
  @UseGuards(UploadPermission)
  @UseInterceptors(upload)
  async importAndUpdate(@Req() req:any,@UploadedFile() file:Express.Multer.File,@Body() body:any) {
    return this.receive(req,file,body,true);
  }
  private async receive(req:any,file:Express.Multer.File,body:unknown,autoPublish:boolean){
    ensure(file?.path,'Selecione um arquivo.');
    try {
      const input=parse(importInput,body);
      ensure(input.mode!=='full'||input.confirmFullCoverage==='true','Confirme a cobertura completa declarada.');
      const metadata=!input.referenceAt && /\.xls[xm]$/i.test(file.originalname) ? await workbookModified(file.path) : undefined;
      const date=input.referenceAt || metadata || input.fileModified;
      ensure(date,'O arquivo não informa a data de referência. Selecione o arquivo original pelo portal.');
      const reference=new Date(date);
      ensure(+reference<=Date.now()+60000,'Data de referência no futuro.');
      const result=await enqueue(req.actor,file,reference,input.mode,input.sheetName,autoPublish,input.confirmFullCoverage==='true',
        {referenceSource:input.referenceAt?'declared':metadata?'workbook':'file',coverageFrom:input.coverageFrom,coverageTo:input.coverageTo,reprocess:input.reprocess==='true'});
      void this.work();
      return result;
    } finally {await rm(file.path,{force:true});}
  }
  @Post(':id/publish') async publish(@Req() req: any, @Param('id') id: string) {
    towerAccess(req, 'import');
    const result = await publishImport(req.actor, parse(uuid, id));
    if (result.status !== 'PUBLISHED')
      throw new ConflictException('A base não foi atualizada. Confira as inconsistências do lote.');
    return result;
  }
  @Post(':id/restore') restore(@Req() req: any, @Param('id') id: string, @Body() body: any) {
    towerAccess(req, 'reverse');
    if (!['SUPERADMIN', 'ADMIN'].includes(req.actor.role))
      throw new ForbiddenException('Restauração restrita à administração.');
    return restoreImport(
      req.actor,
      parse(uuid, id),
      parse(z.string().trim().min(5).max(500), body.reason),
    );
  }
}
