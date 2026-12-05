import {Controller,Get,Post,Param,Query,Req,Res,UploadedFile,UseGuards,UseInterceptors,Injectable,CanActivate,ExecutionContext} from '@nestjs/common';
import {FileInterceptor} from '@nestjs/platform-express';
import {Response} from 'express';
import {z} from 'zod';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,writeFile,readFile,unlink} from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {db,transaction,Tx} from '../db';
import {config} from '../config';
import {Actor,authorize} from '../access';
import {parse,ensure} from '../validation';
import {towerAccess} from './security';
import {recordEvent} from './yard';
const ownerSchema=z.object({kind:z.enum(['document','appointment','unloading','unshipped']),id:z.string().trim().min(1).max(160)});
type Owner=z.infer<typeof ownerSchema>;
async function owner(a:Actor,p:Owner,tx:Tx=db){
 if(p.kind==='unshipped'){
   authorize(a,'operational','edit');
   const rows=await tx.$queryRaw<any[]>`SELECT 1 FROM ssa_unshipped_rows r JOIN ssa_unshipped_runs b ON b.id=r.run_id WHERE b.branch_id=${a.branchId}::uuid AND b.published_at IS NOT NULL AND encode(sha256(convert_to(r.document_key,'UTF8')),'hex')=${p.id} LIMIT 1`;
   ensure(rows.length,'Documento fora da filial.');return;
 }
 const rows=p.kind==='document'?await tx.$queryRaw<any[]>`SELECT id FROM logistics_documents WHERE branch_id=${a.branchId}::uuid AND id::text=${p.id} AND active`
 :p.kind==='appointment'?await tx.$queryRaw<any[]>`SELECT id FROM ssa_appointments WHERE branch_id=${a.branchId}::uuid AND id::text=${p.id}`
 :await tx.$queryRaw<any[]>`SELECT trip FROM ssa_unloading WHERE branch_id=${a.branchId}::uuid AND trip=${p.id}`;
 ensure(rows.length,'Registro não encontrado na filial.');
}
export async function listAttachments(a:Actor,input:unknown){
 const p=parse(ownerSchema,input);await owner(a,p);
 return {rows:await db.$queryRaw`SELECT id,filename,mime,size,created_at AS "createdAt" FROM ssa_attachments WHERE branch_id=${a.branchId}::uuid
  AND (${p.kind}='unshipped' AND unshipped_key=${p.id} OR ${p.kind}='document' AND document_id::text=${p.id} OR ${p.kind}='appointment' AND appointment_id::text=${p.id} OR ${p.kind}='unloading' AND trip=${p.id}) ORDER BY created_at DESC`};
}
export async function attach(a:Actor,input:unknown,file:Express.Multer.File){
 const p=parse(ownerSchema,input);authorize(a,'operational',p.kind==='unshipped'?'edit':p.kind==='appointment'?'schedule':p.kind==='unloading'?'unload':'treat');
 await owner(a,p);ensure(file?.buffer?.length&&file.buffer.length<=config.maxUpload,'Selecione um arquivo dentro do limite configurado.');
 const pdf=file.buffer.subarray(0,5).toString()==='%PDF-',png=file.buffer.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'));
 const jpg=file.buffer[0]===255&&file.buffer[1]===216&&file.buffer[2]===255;
 ensure(pdf||png||jpg,'Anexe somente PDF, PNG ou JPEG válidos.');
 const storageKey=randomUUID(),directory=path.join(config.storage,'ssa-evidence'),target=path.join(directory,storageKey);
 await mkdir(directory,{recursive:true,mode:0o700});await writeFile(target,file.buffer,{mode:0o600,flag:'wx'});
 try{
  if(config.scanner){
   try{
    await promisify(execFile)(config.scanner.executable,[...config.scanner.args,target],{windowsHide:true,timeout:30000});
   }catch{ensure(false,'O verificador corporativo não aprovou o arquivo ou está indisponível.');}
  }
  return await transaction(async tx=>{
   await owner(a,p,tx);
   const filename=path.basename(file.originalname).replace(/[\r\n\x00]/g,'').slice(0,200),mime=pdf?'application/pdf':png?'image/png':'image/jpeg',hash=createHash('sha256').update(file.buffer).digest('hex');
   const [row]=await tx.$queryRaw<any[]>`INSERT INTO ssa_attachments(branch_id,document_id,appointment_id,trip,unshipped_key,filename,storage_key,mime,size,sha256,user_id)
    VALUES(${a.branchId}::uuid,${p.kind==='document'?p.id:null}::uuid,${p.kind==='appointment'?p.id:null}::uuid,${p.kind==='unloading'?p.id:null},${p.kind==='unshipped'?p.id:null},${filename},${storageKey}::uuid,${mime},${file.buffer.length},${hash},${a.id}::uuid) RETURNING id,filename`;
   await recordEvent(tx,a,'attachment',{id:row.id,owner:p,filename,size:file.buffer.length,sha256:hash},p.kind==='unloading'?p.id:null);
   return row;
  });
 }catch(e){await unlink(target);throw e;}
}
export async function evidence(a:Actor,id:string){
 parse(z.uuid(),id);
 const [r]=await db.$queryRaw<any[]>`SELECT * FROM ssa_attachments WHERE id=${id}::uuid AND branch_id=${a.branchId}::uuid`;
 ensure(r,'Anexo não encontrado na filial.');
 if(r.unshipped_key)authorize(a,'operational','edit');
 const content=await readFile(path.join(config.storage,'ssa-evidence',r.storage_key));
 ensure(createHash('sha256').update(content).digest('hex')===r.sha256,'Falha de integridade do anexo.');
 return {filename:r.filename,mime:r.mime,content};
}
@Injectable() class AttachmentUploadGuard implements CanActivate {
 canActivate(ctx:ExecutionContext){const req=ctx.switchToHttp().getRequest();towerAccess(req,req.query?.kind==='unshipped'?'edit':'create');return true;}
}
@Controller('ssa/evidence') export class EvidenceController {
 @Get() list(@Req() r:any,@Query() q:any){return listAttachments(towerAccess(r),q);}
 @Post() @UseGuards(AttachmentUploadGuard) @UseInterceptors(FileInterceptor('file',{limits:{fileSize:config.maxUpload,files:1,fields:0}}))
 upload(@Req() r:any,@Query() q:any,@UploadedFile() f:Express.Multer.File){return attach(towerAccess(r,q.kind==='unshipped'?'edit':'create'),q,f);}
 @Get(':id') async download(@Req() r:any,@Param('id') id:string,@Res() res:Response){const f=await evidence(towerAccess(r),id);res.setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(f.filename));res.type(f.mime).send(f.content);}
}
