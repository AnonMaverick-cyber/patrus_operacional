import {describe,expect,it} from 'vitest';
import {deadlineWindow,resolveLocation,tripTotals} from './tower-domain';

describe('SSA operational location',()=>{
 it.each(['waiting','unloading'])('uses current Benner %s status as confirmed presence',statusKey=>{
  const result=resolveLocation({eligible:true,unitCode:'SSA',unitName:'Salvador',statusKey,gpsStale:true,trackingConflict:true,tracking:{location:'Cidade antiga',distanceKm:800,extra:{eta:'2026-11-27T12:00:00-03:00',etaScope:'destination'}}});
  expect(result).toMatchObject({
   show:true,location:'Filial SSA — Salvador',source:'BENNER',presenceAtUnit:true,
   distanceKm:0,distanceScope:'destination',arrivalLabel:'Já chegou',trackingRequired:false,
  });
  expect(result.eta).toBeNull();
  expect(result.trackingConflict).toBe(true);
 });

 it('does not infer current presence from a historical row or from a released local event',()=>{
  expect(resolveLocation({eligible:false,unitCode:'SSA',unitName:'Salvador',statusKey:'waiting'}).show).toBe(false);
  expect(resolveLocation({eligible:true,unitCode:'SSA',unitName:'Salvador',statusKey:'waiting',stage:'released'}))
   .toMatchObject({presenceAtUnit:false,source:'PORTAL',arrivalLabel:'Liberação registrada',trackingRequired:false});
 });

 it('keeps distributed FEC cargo separate from an active transfer',()=>{
  expect(resolveLocation({eligible:true,unitCode:'SSA',unitName:'Salvador',statusKey:'distribution',currentBranch:'FEC'}))
   .toMatchObject({location:'Filial FEC — Feira de Santana',source:'BENNER',presenceAtUnit:false,arrivalLabel:'Aguardando início da transferência'});
  expect(resolveLocation({eligible:true,unitCode:'SSA',unitName:'Salvador',statusKey:'transfer',tracking:{location:'Feira de Santana/BA',distanceKm:120,extra:{eta:'2026-11-26T12:00:00-03:00',etaScope:'destination',distanceScope:'destination'}}}))
   .toMatchObject({location:'Feira de Santana/BA',source:'APISUL',presenceAtUnit:false,distanceKm:120,trackingRequired:true});
 });

 it('counts unique trailer plates and bitrem composition without grouping by tractor',()=>{
  const totals=tripTotals([
   {trip:'T1',statusKey:'waiting',presenceAtUnit:true,tractor:'CAB1234',trailer1:'TRL0001',trailer2:'TRL0002',docs:5,volumes:20,priority:'P3'},
   {trip:'T2',statusKey:'unloading',presenceAtUnit:true,tractor:'CAB1234',trailer1:'TRL0003',docs:4,volumes:12,priority:'P3'},
  ],deadlineWindow({horizon:3},'2026-11-26'),'docs');
  expect(totals).toMatchObject({trips:2,presentTrailers:3,waitingTrailers:2,unloadingTrailers:1,bitrems:1,simpleCompositions:1,uniqueTractors:1,docs:9,volumes:32});
 });
});
