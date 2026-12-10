import { Controller, Get, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { listSchedulingQueue, exportSchedulingQueue, exportSchedulingWorkbook } from './scheduling-queue';
import { towerAccess } from './security';

@Controller('ssa/scheduling-queue')
export class SchedulingQueueController {
  @Get()
  list(@Req() req: Parameters<typeof towerAccess>[0], @Query() query: unknown) {
    return listSchedulingQueue(towerAccess(req), query);
  }

  @Get('export')
  async export(@Req() req: Parameters<typeof towerAccess>[0], @Query() query: unknown, @Res() res: Response) {
    const csv = await exportSchedulingQueue(towerAccess(req, 'export'), query);
    return res.attachment('fila-agendamentos.csv').type('text/csv; charset=utf-8').send(csv);
  }

  @Get('export.xlsx')
  async workbook(@Req() req:Parameters<typeof towerAccess>[0],@Query() query:unknown,@Res() res:Response) {
    const bytes=await exportSchedulingWorkbook(towerAccess(req,'export'),query);
    return res.attachment('agendamento.xlsx').send(bytes);
  }
}
