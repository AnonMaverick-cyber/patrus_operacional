import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { towerAccess } from './security';
import { changeSchedulingWork, readSchedulingWork } from './scheduling-work';

@Controller('ssa/scheduling-work')
export class SchedulingWorkController {
  @Get(':documentId')
  detail(@Req() req: Parameters<typeof towerAccess>[0], @Param('documentId') id: string,
    @Query('before') before?: string) {
    return readSchedulingWork(towerAccess(req), id, before);
  }

  @Post(':documentId')
  change(@Req() req: Parameters<typeof towerAccess>[0], @Param('documentId') id: string,
    @Body() body: unknown) {
    return changeSchedulingWork(towerAccess(req, 'treat'), id, body);
  }
}
