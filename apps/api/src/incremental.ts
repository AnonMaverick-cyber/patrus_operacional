import {createHash,randomUUID} from 'node:crypto';
import {Actor,authorize,scope} from './access';
import {db,Tx,withEffectiveDate} from './db';
import {ensure} from './validation';
import {Ledger,critical,audit,stock,obligationMovement} from './ledger';
import {Catalog} from './catalog';
import {commitExtended,historyTarget,sourceKey} from './import-history';
import {position,publishPositions} from './tracking';

export const managed=(t:string)=>['daily','drivers','jacks','apisul'].includes(t);
const json=(v:any)=>JSON.parse(JSON.stringify(v));
const same=(a:any,b:any)=>JSON.stringify(a)===JSON.stringify(b);
const canon=(v:any)=>String(v??'').trim().toLocaleLowerCase('pt-BR');
export function identity(target:string,d:any){
  if(target==='drivers')return 'driver:'+canon(d.registration||d.name);
  if(target==='jacks')return 'jack:'+canon(d.code);
  if(target==='apisul')return 'trip:'+canon(d.trip);
  return sourceKey(historyTarget(d.operation),d);
}
async function catalogMatch(tx:Tx,actor:Actor,t:string,d:any){
  if(t==='jacks'){
    const j=await tx.palletJack.findUnique({where:{code:d.code}});
    ensure(!j||j.branchId===actor.branchId,'Equipamento cadastrado em outra filial.');
    return j;
  }
  const found=await tx.driver.findMany({where:{branchId:actor.branchId,OR:[{name:{equals:String(d.name),mode:'insensitive'}},...(d.registration?[{registration:{equals:String(d.registration),mode:'insensitive' as const}}]:[])]},take:3});
  ensure(found.length<2,'Nome ou matrícula ambíguos; confira o cadastro.');
  const row=found[0];
  ensure(!row||!d.registration||!row.registration||canon(row.registration)===canon(d.registration),'Nome associado a outra matrícula.');
  return row;
}
export async function classify(tx:Tx,actor:Actor,t:string,d:any):Promise<{state:string;id?:string;version?:number;reason?:string}> {
  if(t==='apisul'){position(d);return {state:'NEW'};}
  if(t==='drivers'||t==='jacks'){
    const row:any=await catalogMatch(tx,actor,t,d);
    if(!row)return {state:'NEW'};
    const changed=Object.keys(d).filter(k=>canon(row[k] instanceof Date?row[k].toISOString():row[k])!==canon(d[k]));
    if(t==='jacks'&&changed.some(k=>['status','responsible','location','condition'].includes(k)) && (row.withdrawnAt||changed.includes('status')))return {state:'ERROR',reason:'Alteração de custódia ou situação exige movimentação vinculada.'};
    return {state:changed.length?'UPDATED':'DUPLICATE',id:row.id,version:row.version};
  }
  const op=historyTarget(d.operation);
  if(op==='dispatch-history'){
    const docs=await tx.dispatch.findMany({where:{branchId:actor.branchId,document:d.document,status:{notIn:['REVERSED','CANCELLED']}},include:{items:{include:{palletType:true}},driver:true,vehicle:true},take:2});
    if(!docs.length)return {state:'NEW'};
    const doc=docs[0],item=doc.items.find(i=>i.palletType.code===d.palletCode);
    if(docs.length!==1||!item||+doc.date!==+new Date(d.date)||canon(doc.driver.name)!==canon(d.driver)||doc.vehicle.plate!==d.plate)return {state:'ERROR',reason:'Documento existente com data, item ou responsável incompatível.'};
    const changed=item.quantity!==d.quantity||+doc.dueDate!==+new Date(d.dueDate)||['route','trip','trailer','checker','notes'].some(k=>d[k]!==undefined && (k==='notes'?(doc.notes.split(' · Planilha: ')[0]!==d.notes && !doc.notes.endsWith('. '+d.notes)):(doc as any)[k]!==d[k]));
    if(changed && await tx.obligation.count({where:{documentId:doc.id,OR:[{settled:{gt:0}},{qualityPending:{gt:0}},{allocations:{some:{}}}]}}))return {state:'ERROR',reason:'Saída com devolução vinculada. Confira o documento antes de solicitar estorno.'};
    return {state:changed?'UPDATED':'DUPLICATE',id:doc.id,version:doc.version};
  }
  const record=await tx.importRecord.findUnique({where:{branchId_sourceKey:{branchId:actor.branchId,sourceKey:sourceKey(op,d)}}});
  if(!record)return {state:'NEW'};
  const batch=await tx.importBatch.findUniqueOrThrow({where:{id:record.batchId}});
  const original=(batch.rows as any[]).find(r=>sourceKey(op,r.data)===record.sourceKey);
  if(original && Object.keys(d).filter(k=>k!=='operation').every(k=>canon(d[k])===canon(original.data[k])))return {state:'DUPLICATE',id:record.targetId||undefined};
  return {state:'ERROR',reason:'Documento conferido com valores diferentes. É necessário estorno ou tratamento da divergência.'};
}
async function dispatchState(tx:Tx,id:string,palletCode:string){
  const doc=await tx.dispatch.findUniqueOrThrow({where:{id},include:{items:{include:{palletType:true}}}});
  const item=doc.items.find(i=>i.palletType.code===palletCode);
  ensure(item,'Item de saída ausente.');
  return {id,quantity:item.quantity,itemId:item.id,palletTypeId:item.palletTypeId,palletCode,version:doc.version,status:doc.status,date:doc.date.toISOString(),dueDate:doc.dueDate.toISOString(),notes:doc.notes,trip:doc.trip,trailer:doc.trailer,checker:doc.checker,route:doc.route};
}
async function correctDispatch(tx:Tx,actor:Actor,batchId:string,previous:any,next:any){
  authorize(actor,'dispatches','edit');authorize(actor,'stock','adjust');
  const o=await tx.obligation.findFirstOrThrow({where:{documentId:previous.id,itemId:previous.itemId}});
  ensure(!o.settled&&!o.qualityPending&&o.confirmed===previous.quantity && !(await tx.returnAllocation.count({where:{obligationId:o.id}})),'Há baixa ou devolução posterior; confira o documento.');
  const difference=next.quantity-previous.quantity;
  await withEffectiveDate(new Date(previous.date),async()=>{
    if(difference){
      await stock(tx,actor,actor.branchId,o.palletTypeId,'AVAILABLE',-difference,'IMPORT_CORRECTION',previous.id,batchId);
      await stock(tx,actor,actor.branchId,o.palletTypeId,'DRIVER',difference,'IMPORT_CORRECTION',previous.id,batchId);
      await obligationMovement(tx,actor,o,difference,0,previous.id,'IMPORT_CORRECTION',batchId);
      await tx.obligation.update({where:{id:o.id},data:{original:next.quantity}});
      await tx.dispatchItem.update({where:{id:o.itemId},data:{quantity:next.quantity}});
    }
    await tx.obligation.updateMany({where:{documentId:previous.id},data:{dueDate:new Date(next.dueDate)}});
    await tx.dispatch.update({where:{id:previous.id},data:{dueDate:new Date(next.dueDate),route:next.route,trip:next.trip,trailer:next.trailer,checker:next.checker,notes:next.notes,version:{increment:1}}});
  });
}
async function change(tx:Tx,batchId:string,kind:string,targetId:string,before:any,after:any){
  await tx.importChange.create({data:{batchId,kind,targetId,before:before?json(before):undefined,after:json(after)}});
}
export async function commitIncremental(tx:Tx,actor:Actor,b:any,rows:any[]){
  const valid=rows.filter(r=>r.valid);
  for(const r of valid){
    const now=await classify(tx,actor,b.target,r.data);
    ensure(same(now,r.review),'Os registros mudaram desde a prévia. Valide o arquivo novamente.');
  }
  if(b.target==='apisul'){
    authorize(actor,'apisul','import');
    ensure((await tx.branch.findUniqueOrThrow({where:{id:actor.branchId}})).code==='SSA','Selecione a filial SSA.');
    ensure(valid.length===rows.length&&rows.length>0,'Uma captura incompleta não pode substituir o monitoramento.');
    const run=await publishPositions(tx,actor.branchId,'XLSX',b.id,b.effectiveDate||b.createdAt,valid.map(r=>r.data));
    return run.count;
  }
  const actionable=valid.filter(r=>r.review.state!=='DUPLICATE');
  if(b.target==='drivers'||b.target==='jacks'){
    for(const r of actionable){
      const before:any=await catalogMatch(tx,actor,b.target,r.data);
      const input={...before,...r.data};
      const result=await new Catalog().save(actor,b.target,input,before?.id);
      if(b.target==='jacks'&&!before){
        const status=r.data.status||'AVAILABLE';
        ensure(['AVAILABLE','IN_USE','LOANED','TRANSFER','IN_TRANSIT','PENDING_RETURN','MAINTENANCE','DAMAGED','WAITING_PARTS','UNAVAILABLE','RETIRED'].includes(status),'Situação da paleteira inválida.');
        ensure(status==='AVAILABLE'||r.data.responsible,'Informe o responsável pelo saldo inicial de equipamentos.');
        await tx.palletJack.update({where:{id:result.id},data:{status}});
        await tx.jackMovement.create({data:{branchId:actor.branchId,jackId:result.id,kind:'MIGRATION_OPENING',responsible:r.data.responsible||actor.name,location:result.location,userId:actor.id,checklist:{},notes:b.filename}});
      }
      await change(tx,b.id,b.target,result.id,before,{version:result.version});
    }
    return actionable.length;
  }
  for(const r of actionable.filter(r=>r.review.state==='UPDATED')){
    const before=await dispatchState(tx,r.review.id,r.data.palletCode);
    await correctDispatch(tx,actor,b.id,before,{...before,...r.data});
    await change(tx,b.id,'dispatch-update',before.id,before,await dispatchState(tx,before.id,r.data.palletCode));
  }
  const fresh=actionable.filter(r=>r.review.state==='NEW');
  if(fresh.length){
    const n=await commitExtended(tx,actor,{...b,target:'history'},fresh);
    ensure(n===fresh.length,'Identificador já utilizado; confira os documentos antes de confirmar.');
    const keys=await tx.importRecord.findMany({where:{batchId:b.id}});
    const marked=new Set<string>();
    for(const r of fresh){
      const target=historyTarget(r.data.operation),record=keys.find(k=>k.sourceKey===sourceKey(target,r.data));
      if(record?.targetId&&!marked.has(target+record.targetId)){
        marked.add(target+record.targetId);
        await change(tx,b.id,target,record.targetId,null,{row:r.row});
      }
    }
  }
  return actionable.length;
}
export async function undoImport(actor:Actor,id:string,reason:string,key:string){
  authorize(actor,'imports','reverse');ensure(reason?.trim().length>=10,'Descreva a justificativa da reversão.');
  return critical(actor,key,{action:'undo-import',id,reason},async tx=>{
    const b=await tx.importBatch.findUniqueOrThrow({where:{id},include:{changes:true}});scope(actor,b.branchId);
    ensure(b.status==='COMMITTED' && b.changes.length>0,'Lote sem alterações reversíveis.');
    const changes=b.changes.sort((a,b)=>Number((b.after as any).version||0)-Number((a.after as any).version||0));
    const checked=new Set<string>();
    for(const c of changes){
      const a:any=c.after;
      if(['drivers','jacks'].includes(c.kind)){
        authorize(actor,c.kind,'edit');
        const model:any=c.kind==='drivers'?tx.driver:tx.palletJack;
        const current=await model.findUniqueOrThrow({where:{id:c.targetId}});
        ensure(current.version===a.version,'O cadastro possui alterações posteriores.');
        const used=c.kind==='drivers'?(await tx.dispatch.count({where:{driverId:c.targetId,createdAt:{gt:b.committedAt!}}})+await tx.jackMovement.count({where:{driverId:c.targetId,createdAt:{gt:b.committedAt!}}})):await tx.jackMovement.count({where:{jackId:c.targetId,kind:{not:'MIGRATION_OPENING'},createdAt:{gt:b.committedAt!}}});
        ensure(!used,'O cadastro foi utilizado após a importação.');
        const old:any=c.before;
        if(old){const {id:_,branchId,createdAt,version,...fields}=old;await model.update({where:{id:c.targetId},data:{...fields,version:{increment:1}}});}
        else await model.update({where:{id:c.targetId},data:{...(c.kind==='drivers'?{active:false}:{status:'RETIRED'}),version:{increment:1}}});
      }else if(c.kind==='dispatch-update'){
        const current=await dispatchState(tx,c.targetId,a.palletCode);
        if(!checked.has(c.targetId))ensure(current.version===a.version,'A saída foi alterada após a importação.');
        checked.add(c.targetId);await correctDispatch(tx,actor,id,current,c.before);
      }else{
        ensure(c.kind!=='receipt-history','Recebimento conferido exige tratamento formal da RPS.');
        ensure(!await tx.auditLog.count({where:{recordId:c.targetId,createdAt:{gt:b.committedAt!},action:{notIn:['VIEW','EXPORT']}}}),'Documento alterado após a importação.');
        await new Ledger().reverse(actor,c.targetId,reason,randomUUID());
      }
    }
    await tx.importRecord.deleteMany({where:{batchId:id}});
    await tx.importBatch.update({where:{id},data:{status:'REVERTED'}});
    await audit(tx,actor,'IMPORT_REVERSE','imports',id,{changes:changes.length},undefined,reason);
    return {id,status:'REVERTED'};
  });
}

