import { Body, Controller, Get, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { rm } from 'node:fs/promises';
import { z } from 'zod';
import { ensure, parse, uuid } from '../validation';
import { importUpload } from './import-controller';
import { comparisonKinds, compareSchedulingBatches, schedulingBatchCatalog } from './scheduling-imports-compare';
import { headers } from './import-reader';
import { previewInput, templates, templateById, saveTemplate } from './scheduling-imports-templates';
import { previewSchedulingPaste, queueSchedulingFile } from './scheduling-imports-paste';
import { ImportUploadGuard, towerAccess } from './security';

@Controller('ssa/scheduling-imports')
export class SchedulingImportsController {
  @Get('templates')
  async listTemplates(@Req() req: Parameters<typeof towerAccess>[0]) {
    return {items:await templates(towerAccess(req,'import')),fields:[...new Set(headers)]};
  }

  @Post('templates')
  createTemplate(@Req() req: Parameters<typeof towerAccess>[0], @Body() body:unknown) {
    return saveTemplate(towerAccess(req,'import'),body);
  }

  @Post('preview')
  @UseGuards(ImportUploadGuard)
  @UseInterceptors(importUpload)
  async preview(@Req() req: Parameters<typeof towerAccess>[0], @UploadedFile() file: Express.Multer.File, @Body() body: unknown) {
    ensure(file?.path, 'Selecione um arquivo ou cole os dados do Excel.');
    try {
      const actor = towerAccess(req,'import');
      const input = parse(previewInput,body);
      const reference = new Date(input.referenceAt);
      ensure(+reference <= Date.now()+60000, 'Data de referência no futuro.');
      const template = input.templateId ? await templateById(actor,input.templateId) : undefined;
      if (/\.tsv$/i.test(file.originalname)) return await previewSchedulingPaste(actor,file.path,reference,input,template);
      ensure(/\.(xlsx|csv)$/i.test(file.originalname),'Envie XLSX com aba DADOS, CSV ou colagem do Excel.');
      return await queueSchedulingFile(actor,file,reference,input,template);
    } finally {
      await rm(file.path,{ force:true });
    }
  }

  @Get('batches')
  batches(@Req() req: Parameters<typeof towerAccess>[0]) {
    return schedulingBatchCatalog(towerAccess(req,'import'));
  }

  @Get('compare')
  compare(@Req() req: Parameters<typeof towerAccess>[0], @Query() query: unknown) {
    const actor = towerAccess(req,'import');
    const {before,after,kind,page} = parse(z.object({
      before:uuid, after:uuid, kind:z.enum(comparisonKinds).default('modified'),
      page:z.coerce.number().int().min(1).max(1000000).default(1),
    }),query);
    return compareSchedulingBatches(actor,before,after,kind,page);
  }
}
