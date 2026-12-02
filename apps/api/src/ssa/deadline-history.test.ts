import {describe,it,expect} from 'vitest';
import {deadlineHistory,documentTiming} from './deadline-history';
import {bahiaDay,checkedDay,horizonOf} from './deadlines';

const v=(day:string,originalDue:string|null,currentDue:string|null=null)=>({referenceAt:day+'T07:00:00-03:00',receivedAt:'2026-11-25T12:00:00Z',originalDue,currentDue});
describe('Evidências dos prazos e calendário da Bahia',()=>{
 it('considera a meia-noite local na virada do dia',()=>{
  expect(bahiaDay(new Date('2026-11-24T02:59:59Z'))).toBe('2026-11-23');
  expect(bahiaDay(new Date('2026-11-24T03:00:00Z'))).toBe('2026-11-24');
 });
 it('rejeita datas inexistentes e horizontes não suportados',()=>{
  expect(()=>checkedDay('2026-02-29')).toThrow();
  expect(checkedDay('2028-02-29')).toBe('2028-02-29');
  expect(()=>horizonOf(8)).toThrow();
  expect([7,15,30].map(horizonOf)).toEqual([7,15,30]);
 });
 it('ordena bases históricas e não conta reimportações sem mudança como alteração de prazo',()=>{
  const h=deadlineHistory([v('2026-11-25','2026-11-26','2026-11-28'),v('2026-11-23','2026-11-26'),v('2026-11-24','2026-11-26','2026-11-26')]);
  expect(h.changeCount).toBe(1);
  expect(h.changes[0]).toMatchObject({previous:'2026-11-26',due:'2026-11-28',source:'Atual',reason:null});
 });
 it('registra retirada e restabelecimento de prazo sem inventar data para RPS',()=>{
  expect(deadlineHistory([v('2026-11-23',null)]).changeCount).toBe(0);
  const h=deadlineHistory([v('2026-11-23','2026-11-26'),v('2026-11-24',null),v('2026-11-25','2026-11-28','')]);
  expect(h.changeCount).toBe(2);
  expect(h.changes.map(x=>x.source)).toEqual(['Original','Sem prazo']);
  expect(h.changes[1].due).toBeNull();
 });
});

it('separa idade, atraso realizado e início de viagem na virada do ano',()=>{
 const result=documentTiming({V:'2026-12-01',W:'2026-12-30',X:'2027-01-02',Y:'2027-01-01',AZ:''},'2027-01-10');
 expect(result).toMatchObject({ageDays:40,remainingDays:null,overdueDays:0,originalDeliveryDifference:2,updatedDeliveryDifference:-1,tripStartStatus:'Sem data de início'});
 expect(documentTiming({W:'2027-01-04',AZ:'2027-01-02'},'2027-01-01')).toMatchObject({remainingDays:3,overdueDays:0,tripStartStatus:'Dia seguinte'});
 expect(documentTiming({W:'2027-02-30'},'2027-03-01').overdueDays).toBeNull();
});
