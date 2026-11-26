import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { towerAccess } from './security';
import { productivity, saveProductivityGoals, updateCustomer } from './workspaces';

@Controller('ssa')
export class WorkspacesController {
  @Get('productivity') productivity(@Req() req:any,@Query() query:any) {
    return productivity(towerAccess(req).branchId,query);
  }
  @Post('productivity/goals') goals(@Req() req:any,@Body() input:unknown) {
    return saveProductivityGoals(towerAccess(req,'edit'),input);
  }
  @Patch('customers/:id') customer(@Req() req:any,@Param('id') id:string,@Body() input:unknown) {
    return updateCustomer(towerAccess(req,'edit'),id,input);
  }
}
