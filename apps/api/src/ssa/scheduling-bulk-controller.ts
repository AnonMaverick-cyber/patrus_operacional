import { Body, Controller, Post, Req } from '@nestjs/common';
import { confirmSchedulingBulk, previewSchedulingBulk } from './scheduling-bulk-service';
import { towerAccess } from './security';

@Controller('ssa/scheduling-bulk')
export class SchedulingBulkController {
  @Post('preview')
  preview(@Req() req:Parameters<typeof towerAccess>[0], @Body() body:unknown) {
    return previewSchedulingBulk(towerAccess(req,'treat'),body);
  }
  @Post('confirm')
  confirm(@Req() req:Parameters<typeof towerAccess>[0], @Body() body:unknown) {
    return confirmSchedulingBulk(towerAccess(req,'treat'),body);
  }
}
