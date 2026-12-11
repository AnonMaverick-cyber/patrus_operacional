import { Body, Controller, Get, Patch, Post, Query, Req, UploadedFile, UseInterceptors, UseGuards, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { authorize } from '../access';
import { towerAccess } from './security';
import { importWorkbookRules, listSchedulingRules, schedulingRuleHistory, updateSchedulingRule } from './scheduling-rules';

type Request = Parameters<typeof towerAccess>[0];

@Injectable()
class RulesUploadGuard implements CanActivate {
  canActivate(ctx:ExecutionContext) {
    authorize(towerAccess(ctx.switchToHttp().getRequest()),'settings','edit');
    return true;
  }
}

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

  @Post('workbook')
  @UseGuards(RulesUploadGuard)
  @UseInterceptors(FileInterceptor('file',{limits:{fileSize:32*1024*1024,files:1,fields:1,fieldSize:128}}))
  workbook(@Req() req:Request,@UploadedFile() file:Express.Multer.File|undefined,@Body() body:unknown) {
    return importWorkbookRules(towerAccess(req),file,body);
  }
}
