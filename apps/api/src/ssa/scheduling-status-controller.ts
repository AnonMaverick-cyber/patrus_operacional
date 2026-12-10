import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { towerAccess } from './security';
import { listSchedulingStatus, saveSchedulingStatus, schedulingStatusHistory } from './scheduling-status';

type Request = Parameters<typeof towerAccess>[0];

@Controller('ssa/scheduling-status')
export class SchedulingStatusController {
  @Get()
  list(@Req() req: Request) {
    return listSchedulingStatus(towerAccess(req));
  }
  @Post()
  save(@Req() req: Request, @Body() body: unknown) {
    return saveSchedulingStatus(towerAccess(req), body);
  }
  @Get(':key/history')
  history(@Req() req: Request, @Param('key') key: string, @Query('before') before?: string) {
    return schedulingStatusHistory(towerAccess(req), key, before);
  }
}
