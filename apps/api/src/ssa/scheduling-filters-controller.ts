import { Body, Controller, Delete, Get, NotFoundException, Param, Post, Req } from '@nestjs/common';
import { z } from 'zod';
import { db } from '../db';
import { parse, ensure } from '../validation';
import { towerAccess } from './security';
import { schedulingFilters } from './scheduling-queue-filters';

type Request = Parameters<typeof towerAccess>[0];
const inputSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  scope: z.enum(['personal','team']),
  query: z.record(z.string(), z.union([z.string(), z.array(z.string())])),
  hiddenColumns: z.array(z.enum(['Destinatário','CNPJ','Cliente agendado','Ocorrência','Usuário que alterou',
    'Previsão','Status','Responsável','Unidade','Emissão','Série','Remetente','Filial de emissão','Bairro','Cidade de destino','Número NF','Viagem atual','Motorista','Veículo 2','Veículo 3','Volumes','Valor do frete','Controle de agendamento'])).max(23),
});

@Controller('ssa/scheduling-filters')
export class SchedulingFiltersController {
  @Get()
  list(@Req() req: Request) {
    const actor = towerAccess(req);
    return db.$queryRaw`SELECT f.id,f.name,f.scope,f.query,f.hidden_columns AS "hiddenColumns",
      f.owner_id=${actor.id}::uuid AS mine,u.name AS author
      FROM ssa_scheduling_filters f JOIN users u ON u.id=f.owner_id
      WHERE f.branch_id=${actor.branchId}::uuid AND (f.owner_id=${actor.id}::uuid OR f.scope='team')
      ORDER BY f.name,u.name,f.id`;
  }

  @Post()
  async save(@Req() req: Request, @Body() body: unknown) {
    const actor = towerAccess(req);
    const input = parse(inputSchema, body);
    if (input.scope === 'team') towerAccess(req, 'create');
    const filters = schedulingFilters(actor, input.query);
    ensure(input.scope !== 'team' || (filters.includeAccessKey !== '1' && !/^\d{44}$/.test(filters.q ?? '')),
      'Remova a chave CT-e antes de compartilhar o filtro.');
    const {page, ...query} = input.query;
    const [saved] = await db.$queryRaw<{id:string}[]>`INSERT INTO ssa_scheduling_filters
      (branch_id,owner_id,scope,name,query,hidden_columns) VALUES
      (${actor.branchId}::uuid,${actor.id}::uuid,${input.scope},${input.name},${JSON.stringify(query)}::jsonb,${JSON.stringify(input.hiddenColumns)}::jsonb)
      ON CONFLICT (branch_id,owner_id,scope,name) DO UPDATE SET query=excluded.query,hidden_columns=excluded.hidden_columns
      RETURNING id`;
    return saved;
  }

  @Delete(':id')
  async remove(@Req() req: Request, @Param('id') id: string) {
    const actor = towerAccess(req);
    const count = await db.$executeRaw`DELETE FROM ssa_scheduling_filters WHERE id=${parse(z.uuid(),id)}::uuid
      AND branch_id=${actor.branchId}::uuid AND owner_id=${actor.id}::uuid`;
    if (!count) throw new NotFoundException('Filtro não encontrado.');
    return {id};
  }
}
