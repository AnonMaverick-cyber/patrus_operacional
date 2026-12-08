import { describe, expect, it } from 'vitest';
import { HttpException } from '@nestjs/common';
import { AttemptLimiter } from './rate-limit';

describe('attempt limits', () => {
  it('blocks excess attempts with HTTP 429 and resets at expiry', () => {
    const limiter = new AttemptLimiter();
    limiter.consume('account', 1, 1000, 0);
    try {
      limiter.consume('account', 1, 1000, 999);
      throw new Error('Expected throttling');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(429);
    }
    expect(() => limiter.consume('account', 1, 1000, 1000)).not.toThrow();
  });

  it('bounds rotating keys without evicting existing protection', () => {
    const limiter = new AttemptLimiter(2);
    limiter.consume('a', 1, 120000, 0);
    limiter.consume('b', 2, 120000, 0);
    expect(() => limiter.consume('c', 1, 120000, 1)).toThrow();
    expect(() => limiter.consume('a', 1, 120000, 2)).toThrow();
    expect(() => limiter.consume('b', 2, 120000, 2)).not.toThrow();
    expect(() => limiter.consume('c', 1, 120000, 120000)).not.toThrow();
  });

  it('clears a successful account independently of the IP limit', () => {
    const limiter = new AttemptLimiter();
    limiter.consume('account', 1, 1000, 0);
    limiter.consume('ip', 1, 1000, 0);
    limiter.delete('account');
    expect(() => limiter.consume('account', 1, 1000, 1)).not.toThrow();
    expect(() => limiter.consume('ip', 1, 1000, 1)).toThrow();
  });
});
