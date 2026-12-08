import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
export const uuid = z.uuid();
export const text = z.string().trim().max(1000);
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
