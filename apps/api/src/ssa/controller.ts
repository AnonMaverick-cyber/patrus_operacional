import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import {Response} from 'express';
import {pendingUnloadDocuments} from './unload-reconciliation';
import {dashboard,historyDay,television} from './dashboard';
import {documents,detail,trips,tripDetail,tripsForDocument} from './queries';
import {towerAccess,monitorAccess} from './security';
import {readSettings,writeSettings} from './settings';
import {exportReport,reports} from './reporting';
import {can} from '../access';
import {configureIntegration,integrationStatus} from './integrations';
import {distribution,warehouse,customers} from './workspaces';
import { operationalSearch } from './search';
import {captureSnapshot,snapshotRecords,observedHistory} from './history';
import {alertPolicy,saveAlertPolicy} from './alerts';
import {customerRules,saveCustomerRules} from './customer-rules';
import {occurrenceSource} from './occurrence-source';
import {occurrenceAnalytics,occurrenceCategories,saveOccurrenceCategories} from './occurrences';
import {generatedSummaries} from './summaries';
import {integrationHealth,reconciliationQueue} from './integration-health';
import {outboundTransfers,outboundTransferDocuments} from './outbound-transfers';
function administrator(r:any){
 const a=towerAccess(r);
 if(!['ADMIN','SUPERADMIN'].includes(a.role))throw new ForbiddenException('Apenas administradores podem alterar a configuração da torre.');
 return a;
}
@Controller('ssa')
export class TowerController{
 @Get('search') search(@Req() r:any,@Query('q') q:string){return operationalSearch(towerAccess(r),q);}
 @Get('dashboard') overview(@Req() r:any){return dashboard(towerAccess(r).branchId);}
 @Get('document-trips') documentTrips(@Req() r:any,@Query('q') term:string){return tripsForDocument(towerAccess(r).branchId,term);}
 @Get('dashboard/trips') dashboardTrips(@Req() r:any,@Query('importScope') importScope?:string,@Query('reportDeadline') reportDeadline?:string){
   return trips(towerAccess(r).branchId,{importScope,reportDeadline,groupBy:'status',includeDistributed:'true',distributedOrigin:'FEC'},true);
 }
 @Get('summaries') summaries(@Req() r:any,@Query('day') day?:string){return generatedSummaries(towerAccess(r).branchId,day);}
 @Get('history') history(@Req() r:any,@Query('day') day:string){return historyDay(towerAccess(r).branchId,day);}
 @Get('history/records') historyRecords(@Req() r:any,@Query() q:any){return snapshotRecords(towerAccess(r),q);}
 @Get('history/observations') historyObservations(@Req() r:any,@Query() q:any){return observedHistory(towerAccess(r),q);}
 @Post('history/capture') async capture(@Req() r:any){const a=towerAccess(r,'approve');return captureSnapshot(a.branchId,await dashboard(a.branchId));}
 @Get('documents') list(@Req() r:any,@Query() q:any){return documents(towerAccess(r).branchId,q);}
 @Get('occurrences/source') sourceOccurrences(@Req() r:any,@Query() q:any){return occurrenceSource(towerAccess(r).branchId,q);}
 @Get('occurrences/analytics') occurrenceStats(@Req() r:any,@Query('dimension') dimension?:string){return occurrenceAnalytics(towerAccess(r).branchId,dimension);}
 @Get('occurrences/categories') categories(@Req() r:any){return occurrenceCategories(towerAccess(r).branchId);}
 @Patch('occurrences/categories') saveCategories(@Req() r:any,@Body() p:unknown){return saveOccurrenceCategories(towerAccess(r,'approve'),p);}
 @Get('distribution') distribution(@Req() r:any,@Query() q:any){const actor=towerAccess(r);return distribution(actor.branchId,q,['ADMIN','SUPERADMIN','SUPERVISOR'].includes(actor.role));}
 @Get('warehouse') warehouse(@Req() r:any,@Query() q:any){return warehouse(towerAccess(r).branchId,q);}
 @Get('customers') customers(@Req() r:any,@Query() q:any){return customers(towerAccess(r).branchId,q);}
 @Get('documents/:id') document(@Req() r:any,@Param('id') id:string){return detail(towerAccess(r),id);}
 @Get('trips') fleet(@Req() r:any,@Query() q:any){return trips(towerAccess(r).branchId,q);}
 @Get('transfers/outbound') outbound(@Req() r:any,@Query() q:any){return outboundTransfers(towerAccess(r).branchId,q);}
 @Get('transfers/outbound/:trip/documents') outboundDocuments(@Req() r:any,@Param('trip') trip:string,@Query() q:any){return outboundTransferDocuments(towerAccess(r).branchId,trip,q);}
 @Get('trips/:trip') trip(@Req() r:any,@Param('trip') ref:string,@Query() q:any){return tripDetail(towerAccess(r),ref,q);}
 @Get('reports') catalog(@Req() r:any){const a=towerAccess(r);return reports.filter(x=>x.kind!=='imports'||can(a,'operational','import'));}
 @Get('reports/:kind') export(@Req() r:any,@Query() q:any,@Param('kind') kind:string,@Res() res:Response){return exportReport(towerAccess(r,'export'),kind,q,res);}
 @Post('reports/:kind') exportSelected(@Req() r:any,@Body() q:any,@Param('kind') kind:string,@Res() res:Response){return exportReport(towerAccess(r,'export'),kind,q,res);}
 @Get('unloads/:trip/pending-documents') pendingUnload(@Req() r:any,@Param('trip') trip:string){return pendingUnloadDocuments(towerAccess(r).branchId,trip);}
 @Get('tv') tv(@Req() r:any){return television(monitorAccess(r).branchId);}
 @Get('settings') settings(@Req() r:any){return readSettings(administrator(r).branchId);}
 @Get('settings/alerts') alertSettings(@Req() r:any){return alertPolicy(administrator(r).branchId);}
 @Get('settings/customer-rules') clientRules(@Req() r:any){return customerRules(towerAccess(r,'approve'));}
 @Patch('settings/customer-rules') configureClientRules(@Req() r:any,@Body() p:unknown){return saveCustomerRules(towerAccess(r,'approve'),p);}
 @Patch('settings/alerts') configureAlerts(@Req() r:any,@Body() p:unknown){return saveAlertPolicy(administrator(r),p);}
 @Get('integrations/apisul') apisul(@Req() r:any){return integrationStatus(administrator(r));}
 @Get('integrations/health') health(@Req() r:any){return integrationHealth(administrator(r));}
 @Get('integrations/reconciliation') queue(@Req() r:any,@Query() q:unknown){return reconciliationQueue(administrator(r),q);}
 @Patch('integrations/apisul') configureApisul(@Req() r:any,@Body() p:unknown){return configureIntegration(administrator(r),p);}
 @Patch('settings') configure(@Req() r:any,@Body() input:any){return writeSettings(administrator(r),input);}
}

