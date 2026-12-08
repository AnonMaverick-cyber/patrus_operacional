import {describe,it,expect} from 'vitest';
import {presentTelevision} from './tv-presenter';
import {defaults,settingsSchema} from './settings';

const trip=(i:number)=>({trip:'TEST-'+i,trailer1:'AAA1A23',status:'Em transferência',statusKey:'transfer',priority:'P2',docs:2,volumes:7,buckets:{d1:{docs:2}},driver:'PESSOA PRIVADA',tractor:'BBB2B34',reasons:['NOME PRIVADO'],reason:'NOTA PRIVADA',override:'P2',distanceScope:'destination',distanceKm:80,etaScope:'destination',eta:'2026-11-27T15:00:00Z',observedAt:'2026-11-27T12:00:00Z',latitude:-12,longitude:-38,location:'BR-324',gpsStale:false});
function fixture(n=20){const rows=Array.from({length:n},(_,i)=>trip(i));return {
 d:{day:'2026-11-27',referenceAt:'2026-11-27T12:00:00Z',metrics:[{key:'open',label:'Documentos em aberto',value:n*2,unit:'documentos'},{key:'volumes',label:'Volumes',value:n*7,unit:'volumes'}],fleet:{items:rows.slice(0,8),tableItems:rows},charts:[{title:'Documentos por prazo',rows:[{label:'Amanhã',value:n*2}]}]},
 input:{docks:[] as any[],baselines:[] as any[],history:[] as any[],appointments:[] as any[],production:{completed:1,volumes:4,activeHours:1,unloadMinutes:60,yardMinutes:20}}
};}
describe('Projeção segura e completa da TV',()=>{
 it('conta descarga na TV só quando o início está registrado e a operação segue aberta',()=>{
   const {d,input}=fixture(1);
   d.fleet.tableItems[0].statusKey='unloading';
   const counter=()=>presentTelevision(d,defaults(),input).metrics.find(m=>m.key==='trip_unloading')?.value;
   expect(counter()).toBe(0);
   input.docks=[
     {trip:'PAUSADA',status:'paused',startedAt:'2026-11-27T12:00:00Z'},
     {trip:'ATIVA',status:'unloading',startedAt:'2026-11-27T12:10:00Z'},
     {trip:'SEM-INICIO',status:'unloading'},
     {trip:'FINALIZADA',status:'finished',startedAt:'2026-11-27T12:00:00Z',finishedAt:'2026-11-27T13:00:00Z'},
   ];
   expect(counter()).toBe(2);
 });
 it('mantém todas as viagens e os totais, sem o limite do painel resumido',()=>{
   const {d,input}=fixture(37),result=presentTelevision(d,defaults(),input);
   expect(result.fleet).toHaveLength(37);expect(result.arrivals).toHaveLength(37);expect(result.priorities).toHaveLength(37);
   expect(result.sections.find(s=>s.id==='tower')!.rows).toHaveLength(37);
   expect(result.charts.stages.reduce((n,r)=>n+r.value,0)).toBe(37);
   expect(result.metrics.find(m=>m.key==='open')!.value).toBe(74);
   expect(result.charts.deadlines[0]).toMatchObject({label:'Amanhã',value:74,color:'#E60035'});
 });
 it('não expõe pessoas, coordenadas, dados fiscais ou notas livres',()=>{
   const {d,input}=fixture(),result=presentTelevision(d,defaults(),input),json=JSON.stringify(result);
   for(const value of ['PESSOA PRIVADA','NOME PRIVADO','NOTA PRIVADA','latitude','longitude','driver','tractor'])expect(json).not.toContain(value);
   expect(result.fleet[0].reasons).toContain('Prioridade ajustada pela supervisão');
 });
 it('não apresenta distância ou previsão de parada intermediária como destino SSA',()=>{
   const {d,input}=fixture(1);Object.assign(d.fleet.tableItems[0],{distanceScope:'next_stop',etaScope:'next_stop'});
   expect(presentTelevision(d,defaults(),input).arrivals[0]).toMatchObject({distanceKm:null,eta:null});
 });
 it('identifica a última previsão quando a viagem saiu da captura atual',()=>{
   const {d,input}=fixture(1);
   const eta='2026-11-28T18:17:00-03:00';
   Object.assign(d.fleet.tableItems[0],{eta:null,distanceKm:null,distanceScope:'unknown',etaScope:null,
     reconciliation:'unconfirmed',gpsStale:true,lastReportedArrival:{distanceKm:3,eta}});
   expect(presentTelevision(d,defaults(),input).arrivals[0]).toMatchObject({
     eta,distanceKm:3,historicalArrival:true,trackingLabel:'Última captura conhecida',
   });
 });
 it('preserva valores iniciais e volumes sem conciliação, sem inventar descarga',()=>{
   const {d,input}=fixture(1);Object.assign(d.fleet.tableItems[0],{statusKey:'waiting'});
   input.baselines=[{trip:'TEST-0',initial:100,conciliated:20,remaining:60,unknown:10,transferred:10}];
   expect(presentTelevision(d,defaults(),input).unloads[0]).toMatchObject({expected:100,confirmed:20,remaining:80,unknown:10,transferred:10,progress:20});
 });
 it('preserva o total da carga Benner e usa a conferência local quando não existe base inicial',()=>{
   const {d,input}=fixture(1);input.baselines=[{trip:'TEST-0',initial:100,conciliated:50}];
   input.docks=[{trip:'TEST-0',expected:10,confirmed:2,dock:'A',status:'unloading'}];
   expect(presentTelevision(d,defaults(),input).unloads[0]).toMatchObject({expected:100,confirmed:50,remaining:50,source:'Conciliação Benner'});
   input.baselines=[];
   expect(presentTelevision(d,defaults(),input).unloads[0]).toMatchObject({expected:10,confirmed:2,remaining:8,progress:20,source:'Conferência registrada'});
   input.docks[0].expected=0;expect(presentTelevision(d,defaults(),input).unloads[0].progress).toBeNull();
 });
 it('mantém lacunas históricas como desconhecidas e não como zero',()=>{
   const {d,input}=fixture();input.history=[{day:'2026-11-26',metrics:[]},{day:'2026-11-25',metrics:[{key:'open',value:12}]}];
   expect(presentTelevision(d,defaults(),input).charts.history).toEqual([{day:'2026-11-25',documents:12,volumes:null,overdue:null},{day:'2026-11-26',documents:null,volumes:null,overdue:null}]);
 });
 it('aplica sequência, duração específica e omissão de painéis vazios',()=>{
   const {d,input}=fixture(0),settings={...defaults(),tvPanels:['tracking','summary','tower'] as ('tracking'|'summary'|'tower')[],tvPanelSeconds:{summary:25},tvHideEmpty:true};
   const result=presentTelevision(d,settings,input);expect(result.sections.map(s=>s.id)).toEqual(['summary']);expect(result.panelSeconds.summary).toBe(25);
 });
 it('rejeita lista vazia, painéis repetidos, nomes desconhecidos e duração inválida',()=>{
   for(const patch of [{tvPanels:[]},{tvPanels:['summary','summary']},{tvPanels:['invalid']},{tvPanelSeconds:{summary:121}},{tvPanelSeconds:{invalid:20}}])expect(settingsSchema.safeParse({...defaults(),...patch}).success).toBe(false);
 });
});
