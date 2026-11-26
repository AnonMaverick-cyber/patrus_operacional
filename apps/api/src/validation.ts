import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
export const uuid = z.uuid();
export const text = z.string().trim().max(1000);
export const positive = z.number().int().positive().max(1000000);
export const integer = z.number().int().min(0).max(1000000);
export const date = z.coerce.date();
export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success)
    throw new BadRequestException(
      result.error.issues.map((e) => `${e.path.join('.') || 'Campo'}: ${e.message}`).join('; '),
    );
  return result.data;
}
export function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new BadRequestException(message);
}
export const itemSchema = z.object({ palletTypeId: uuid, quantity: positive });
export const dispatchSchema = z.object({
  jackId: uuid.optional(), jackChecked: z.boolean().optional(),
  driverId: uuid,
  vehicleId: uuid,
  date: date,
  dueDate: date,
  trailer: text.default(''),
  route: text.default(''),
  trip: text.default(''),
  document: text.default(''),
  checker: text.min(2),
  notes: text.default(''),
  items: z.array(itemSchema).min(1).max(20),
});
export const transferSchema = z.object({
  originId: uuid.optional(),
  destinationId: uuid,
  rps: text.min(1).max(60),
  rpsDate: date,
  date: date,
  dueDate: date,
  expectedAt: date.optional(),
  driver: text.min(2),
  tractor: text.min(7).max(8),
  trailer: text.min(7).max(8),
  trip: text.default(''),
  checker: text.min(2),
  notes: text.default(''),
  kind: z.enum(['LOAN', 'DEFINITIVE']).default('LOAN'),
  confirmationSource: text.default(''),
  manifest: text.default(''),
  items: z.array(itemSchema).min(1).max(20),
});
export const returnSchema = z.object({
  kind: z.enum(['DRIVER', 'BRANCH']),
  counterpartyId: uuid,
  creditorId: uuid.optional(),
  direction: z.enum(['INBOUND', 'OUTBOUND']).default('INBOUND'),
  rps: text.optional(),
  date: date,
  vehicle: text.default(''),
  trailer: text.default(''),
  driver: text.default(''),
  checker: text.min(2),
  notes: text.default(''),
  source: text.default(''),
  inTransit: z.boolean().default(false),
  planned: z.boolean().default(false),
  manual: z.boolean().default(false),
  rpsDate: date.optional(),
  dispatchedAt: date.optional(),
  expectedAt: date.optional(),
  allocations: z
    .array(z.object({ obligationId: uuid, good: integer, damaged: integer }))
    .min(1)
    .max(100),
});
export function normalizePlate(p: string) {
  return p.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}
export function validatePlate(p: string) {
  ensure(
    /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(normalizePlate(p)),
    'Placa inválida. Utilize ABC1234 ou ABC1D23.',
  );
  return normalizePlate(p);
}
