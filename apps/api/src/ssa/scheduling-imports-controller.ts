import { Body, Controller, Get, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { rm } from 'node:fs/promises';
import { z } from 'zod';
import { ensure, parse, uuid } from '../validation';
import { importUpload } from './import-controller';
import { comparisonKinds, compareSchedulingBatches, schedulingBatchCatalog } from './scheduling-imports-compare';
import { previewSchedulingPaste } from './scheduling-imports-paste';
import { ImportUploadGuard, towerAccess } from './security';

@Controller('ssa/scheduling-imports')
export class SchedulingImportsController {
  @Post('preview')
  @UseGuards(ImportUploadGuard)
  @UseInterceptors(importUpload)
  async preview(@Req() req: Parameters<typeof towerAccess>[0], @UploadedFile() file: Express.Multer.File, @Body() body: unknown) {
    ensure(file?.path, 'Cole os dados do Excel.');
    try {
      const actor = towerAccess(req,'import');
      const { referenceAt } = parse(z.object({ referenceAt:z.iso.datetime({ offset:true }) }).strict(),body);
      const reference = new Date(referenceAt);
      ensure(+reference <= Date.now()+60000, 'Data de referência no futuro.');
      return await previewSchedulingPaste(actor,file.path,reference);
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
