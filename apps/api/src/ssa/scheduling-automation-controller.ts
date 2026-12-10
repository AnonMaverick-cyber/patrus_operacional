import { Body, Controller, Get, Param, Patch, Query, Req } from '@nestjs/common';
import { automationHistory, automationSettings, configureAutomation, readAutomationAlert } from './scheduling-automation';
import { towerAccess } from './security';

type Request = Parameters<typeof towerAccess>[0];

@Controller('ssa/scheduling-automation')
export class SchedulingAutomationController {
  @Get('settings')
  settings(@Req() req: Request) {
    return automationSettings(towerAccess(req));
  }

  @Patch('settings')
  configure(@Req() req: Request,@Body() body: unknown) {
    return configureAutomation(towerAccess(req),body);
  }

  @Get('history')
  history(@Req() req: Request,@Query() query: unknown) {
    return automationHistory(towerAccess(req),query);
  }

  @Patch('alerts/:id/read')
  read(@Req() req: Request,@Param('id') id:string) {
    return readAutomationAlert(towerAccess(req),id);
  }
}
