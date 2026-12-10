import { Body, Controller, Get, Patch, Post, Query, Req } from '@nestjs/common';
import { towerAccess } from './security';
import { importSchedulingRules, listSchedulingRules, schedulingRuleHistory, updateSchedulingRule } from './scheduling-rules';

type Request = Parameters<typeof towerAccess>[0];

@Controller('ssa/scheduling-rules')
export class SchedulingRulesController {
  @Get()
  list(@Req() req: Request) {
    return listSchedulingRules(towerAccess(req));
  }

  @Patch()
  edit(@Req() req: Request, @Body() input: unknown) {
    return updateSchedulingRule(towerAccess(req), input);
  }

  @Get('history')
  history(@Req() req: Request, @Query() query: unknown) {
    return schedulingRuleHistory(towerAccess(req), query);
  }

  @Post('legacy')
  legacy(@Req() req: Request, @Body() input: unknown) {
    return importSchedulingRules(towerAccess(req), input);
  }
}
