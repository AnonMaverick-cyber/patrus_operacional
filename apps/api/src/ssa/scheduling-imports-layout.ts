import { normalizeHeader } from './import-layout';

export type SchedulingAlias = { source:string; target:string };
export type SchedulingProfile = {
  id:string; name:string; version:number; mode:'incremental'|'full'|'historical'; aliases:SchedulingAlias[];
};
export function mapHeaders(cells:unknown[], aliases:SchedulingAlias[]) {
  const labels = new Map(aliases.map(({source,target}) => [normalizeHeader(source),target]));
  return cells.map(cell => labels.get(normalizeHeader(cell)) ?? cell);
}
