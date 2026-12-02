export type TVRow={key?:string;label:string;value:string|number;unit?:string};
export type TVSection={id:string;title:string;scope:string;rows:TVRow[]};
export type TVDatum={key:string;label:string;value:number;color:string};
export type TVTrip={trip:string;trailer1:string|null;trailer2:string|null;line:string|null;status:string;statusKey:string;priority:string;docs:number;volumes:number;overdue:number;today:number;tomorrow:number;location:string|null;distanceKm:number|null;eta:string|null;observedAt:string|null;gpsStale:boolean;historicalArrival?:boolean;trackingLabel?:string;reasons:string[]};
export type TVUnload={trip:string;trailer1:string|null;dock:string|null;status:string;expected:number;confirmed:number;remaining:number;unknown:number;transferred:number;progress:number|null;updatedAt:string|null;source:string};
export type TVHistory={day:string;documents:number|null;volumes:number|null;overdue:number|null};
export type TVPayload={day:string;referenceAt?:string;updatedAt?:string;lastSync?:string;stale:boolean;trackingStale:boolean;seconds:number;panelSeconds:Record<string,number>;includeDistributed:boolean;metrics:{key:string;label:string;value:number;unit:string}[];sections:TVSection[];fleet:TVTrip[];arrivals:TVTrip[];priorities:TVTrip[];unloads:TVUnload[];charts:{stages:TVDatum[];deadlines:TVDatum[];history:TVHistory[];appointments:TVDatum[]}};

