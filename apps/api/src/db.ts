import './config';
import { Prisma, PrismaClient } from '@prisma/client';
import { AsyncLocalStorage } from 'node:async_hooks';
export const db = new PrismaClient();
export type Tx = Prisma.TransactionClient;
const activeTransaction = new AsyncLocalStorage<Tx>();
const effectiveClock = new AsyncLocalStorage<Date>();
export const effectiveNow = () => effectiveClock.getStore() || new Date();
export const withEffectiveDate = <T>(date: Date, fn: () => Promise<T>) =>
  effectiveClock.run(date, fn);
export async function transaction<T>(fn: (tx: Tx) => Promise<T>, timeout = 30000): Promise<T> {
  const nested = activeTransaction.getStore();
  if (nested) return fn(nested);
  for (let retry = 0; ; retry++) {
    try {
      return await db.$transaction((tx) => activeTransaction.run(tx, () => fn(tx)), {
        isolationLevel: 'Serializable',
        maxWait: 15000,
        timeout,
      });
    } catch (e: any) {
      if ((e.code === 'P2034' || e.code === 'P2002') && retry < 4) continue;
      throw e;
    }
  }
}
