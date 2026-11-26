import { afterEach, expect, it, vi } from 'vitest';

const mocks=vi.hoisted(()=>({sync:vi.fn(),tower:vi.fn().mockResolvedValue(undefined),notifications:vi.fn().mockResolvedValue(undefined),sessions:vi.fn().mockResolvedValue({count:0}),passwords:vi.fn().mockResolvedValue({count:0})}));
vi.mock('./tracking',()=>({syncTracking:mocks.sync}));
vi.mock('./ssa/scheduler',()=>({towerJobs:mocks.tower}));
vi.mock('./notifications',()=>({syncNotifications:mocks.notifications}));
vi.mock('./db',()=>({db:{session:{deleteMany:mocks.sessions},passwordReset:{deleteMany:mocks.passwords},setting:{findUnique:vi.fn().mockResolvedValue({value:{enabled:false}})}},transaction:vi.fn()}));
import { BackgroundJobs } from './jobs';

const vitest=process.env.VITEST;
afterEach(()=>{if(vitest===undefined)delete process.env.VITEST;else process.env.VITEST=vitest;});
it('uma coleta externa pendente não bloqueia snapshots, alertas e limpeza das sessões',async()=>{
  delete process.env.VITEST;
  let finish!:()=>void;
  mocks.sync.mockImplementation(()=>new Promise<void>(resolve=>{finish=resolve;}));
  const jobs=new BackgroundJobs();
  const tracking=jobs.trackingTick();
  try{
    await jobs.tick();
    expect(mocks.tower).toHaveBeenCalledOnce();
    expect(mocks.notifications).toHaveBeenCalledOnce();
    expect(mocks.sessions).toHaveBeenCalledOnce();
    await jobs.trackingTick();
    expect(mocks.sync).toHaveBeenCalledOnce();
  }finally{finish();await tracking;}
});
