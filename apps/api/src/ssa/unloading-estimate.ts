type Session={status:string;expected:number;confirmed:number;started_at:Date|null;paused_at:Date|null;finished_at:Date|null;arrived_at:Date;pause_seconds:number};
export function unloadingEstimate(s:Session,now=new Date()){
 const elapsed=s.started_at?Math.max(0,(+(s.finished_at||now)-+s.started_at)/1000):0;
 const paused=Math.max(0,s.pause_seconds+(s.paused_at?(+now-+s.paused_at)/1000:0));
 const active=Math.max(0,elapsed-paused),rate=active>=60&&s.confirmed>0?s.confirmed*3600/active:null;
 const remaining=Math.max(0,s.expected-s.confirmed);
 return {elapsedSeconds:Math.round(elapsed),pauseSeconds:Math.round(paused),activeSeconds:Math.round(active),
  yardMinutes:Math.max(0,Math.round((+(s.started_at||now)-+s.arrived_at)/60000)),volumesPerHour:rate==null?null:Math.round(rate*10)/10,
  estimatedFinish:s.status==='unloading'&&rate&&remaining>0?new Date(+now+remaining/rate*3600000):null,
  estimateReason:s.status==='paused'?'Descarga pausada; falta horário de retomada.':rate==null?'Requer volumes confirmados e ao menos um minuto de atividade.':'Estimativa pelo ritmo dos volumes confirmados, descontando pausas; sujeita a alterações.'};
}
