import { visibleNotifications } from './notifications-controller';
import {Body, Controller, Get, NotFoundException, Param, Patch, Post, Query, Req} from '@nestjs/common';
import {ApiTags} from '@nestjs/swagger';
import {db} from './db';
import {authorize, can} from './access';
import {Catalog} from './catalog';
import {Queries} from './queries';
import {globalSearch} from './ssa/search';
import {parse, uuid} from './validation';
@ApiTags('Operação SSA')
@Controller()
export class PortalController {
  private queries = new Queries();
  private catalog = new Catalog();
  @Get('health') async health() {
    await db.$queryRaw`SELECT 1`;
    return { status: 'ok', database: 'connected' };
  }
  @Post('catalog/:type') save(@Req() r: any, @Param('type') type: string, @Body() b: any) {
    if(type!=='branches')throw new NotFoundException();
    return this.catalog.save(r.actor, type, b);
  }
  @Patch('catalog/:type/:id') edit(
    @Req() r: any,
    @Param('type') type: string,
    @Param('id') id: string,
    @Body() b: any,
  ) {
    if(type!=='branches')throw new NotFoundException();
    return this.catalog.save(r.actor, type, b, parse(uuid, id));
  }
  @Post('users') createUser(@Req() r: any, @Body() b: any) {
    return this.catalog.user(r.actor, b);
  }
  @Patch('users/:id') editUser(@Req() r: any, @Param('id') id: string, @Body() b: any) {
    return this.catalog.user(r.actor, b, parse(uuid, id));
  }
  @Post('users/:id/reset') resetUser(@Req() r: any, @Param('id') id: string) {
    return this.catalog.resetUser(r.actor, parse(uuid, id));
  }
  @Get('settings') settings(@Req() r: any) {
    return this.catalog.settings(r.actor);
  }
  @Post('settings') saveSettings(@Req() r: any, @Body() b: any) {
    return this.catalog.updateSettings(r.actor, b);
  }
  @Post('notifications/:id') async notification(
    @Req() r: any,
    @Param('id') id: string,
    @Body() b: any,
  ) {
    authorize(r.actor, 'notifications');
    return db.notification.updateMany({
      where: { ...visibleNotifications, id: parse(uuid, id), userId: r.actor.id, branchId: r.actor.branchId },
      data: {
        ...(typeof b.read === 'boolean' ? { read: b.read } : {}),
        ...(typeof b.archived === 'boolean' ? { archived: b.archived } : {}),
      },
    });
  }
  @Get('global-search') globalSearch(@Req() r:any,@Query('q') q:string){
    const allowed=r.actor.branch?.code==='SSA'&&r.actor.role!=='MONITOR'&&can(r.actor,'operational');
    return globalSearch(r.actor,q,allowed);
  }
  @Get('list/:type') list(@Req() r: any, @Param('type') type: string, @Query() q: any) {
    if(!['branches','users','audit','notifications'].includes(type))throw new NotFoundException();
    return this.queries.list(r.actor, type, q);
  }
}
