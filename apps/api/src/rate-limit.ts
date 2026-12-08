import { HttpException } from '@nestjs/common';

// Keep active limits when full: evicting them would let rotating keys bypass limits.
export class AttemptLimiter {
  private readonly entries = new Map<string, { count: number; until: number }>();
  private nextSweep = 0;

  constructor(private readonly capacity = 50000) {}

  consume(key: string, max: number, window: number, now = Date.now()) {
    if (now >= this.nextSweep) {
      for (const [key, entry] of this.entries)
        if (entry.until <= now) this.entries.delete(key);
      this.nextSweep = now + 60000;
    }
    const entry = this.entries.get(key);
    if (entry && entry.until > now) {
      if (entry.count >= max) this.reject();
      entry.count++;
      return;
    }
    if (!entry && this.entries.size >= this.capacity) this.reject();
    this.entries.set(key, { count: 1, until: now + window });
  }

  delete(key: string) {
    this.entries.delete(key);
  }

  private reject(): never {
    throw new HttpException('Muitas tentativas. Aguarde alguns minutos e tente novamente.', 429);
  }
}
