import { Prisma } from '@prisma/client';
import { NotFoundException } from '@nestjs/common';
import { db } from '../db';
import { ensure } from '../validation';
import { paging } from './deadlines';

const sql = Prisma.sql;

// The current trip identifies the load. Emission branch and delivery branch
// describe the document and cannot establish the origin of the current trip.
function outboundPopulation(branch: string) {
  return sql`WITH current_documents AS (
    SELECT id, data, reference_at, nullif(trim(data->>'BB'),'') AS trip,
      string_to_array(trim(regexp_replace(upper(coalesce(data->>'BF','')), '[^A-Z0-9]+', ' ', 'g')), ' ') AS route
    FROM logistics_documents
    WHERE branch_id=${branch}::uuid AND active AND NOT missing AND NOT historical_only
      AND nullif(trim(data->>'Y'),'') IS NULL
  ), outbound_trips AS (
    SELECT DISTINCT trip FROM current_documents
    WHERE trip IS NOT NULL AND route[1]='SSA' AND cardinality(route)>1
  ), trip_documents AS (
    SELECT d.* FROM current_documents d JOIN outbound_trips t USING(trip)
  )`;
}

export async function outboundTransfers(branch: string, q: any = {}) {
  const { page, pageSize } = paging(q);
  const search = String(q.q || '').trim().slice(0, 160);
  const destination = String(q.destination || '').trim().toUpperCase();
  const status = String(q.status || '').trim().slice(0, 120);
  ensure(!destination || /^[A-Z0-9]{2,10}$/.test(destination), 'Destino inválido.');
  const prefix = sql`${outboundPopulation(branch)}, grouped AS (
    SELECT trip, count(*)::int AS documents,
      sum((data->>'AI')::numeric)::float8 AS volumes,
      array_remove(array_agg(DISTINCT nullif(trim(data->>'BF'),'') ORDER BY nullif(trim(data->>'BF'),'')),NULL) AS routes,
      array_remove(array_agg(DISTINCT CASE WHEN route[1]='SSA' AND cardinality(route)>1 THEN route[cardinality(route)] END),NULL) AS destinations,
      array_remove(array_agg(DISTINCT nullif(trim(data->>'BC'),'') ORDER BY nullif(trim(data->>'BC'),'')),NULL) AS tractors,
      array_remove(array_agg(DISTINCT nullif(trim(data->>'BG'),'') ORDER BY nullif(trim(data->>'BG'),'')),NULL) AS "trailers1",
      array_remove(array_agg(DISTINCT nullif(trim(data->>'BH'),'') ORDER BY nullif(trim(data->>'BH'),'')),NULL) AS "trailers2",
      array_remove(array_agg(DISTINCT nullif(trim(data->>'BD'),'') ORDER BY nullif(trim(data->>'BD'),'')),NULL) AS drivers,
      array_remove(array_agg(DISTINCT nullif(trim(data->>'AD'),'') ORDER BY nullif(trim(data->>'AD'),'')),NULL) AS statuses,
      count(*) FILTER(WHERE cardinality(route)<2)::int AS "documentsWithoutRoute",
      min(reference_at) AS "referenceFrom", max(reference_at) AS "referenceAt"
    FROM trip_documents GROUP BY trip
  ), fleet AS (
    SELECT *, cardinality(routes)>1 OR cardinality(tractors)>1 OR cardinality("trailers1")>1
      OR cardinality("trailers2")>1 OR cardinality(drivers)>1 AS inconsistent
    FROM grouped
  ), selected AS (
    SELECT * FROM fleet WHERE
      position(lower(${search}) IN lower(concat_ws(' ',trip,array_to_string(routes,' '),array_to_string(destinations,' '),
        array_to_string(tractors,' '),array_to_string("trailers1",' '),array_to_string("trailers2",' '),array_to_string(drivers,' '))))>0
      AND (${destination}='' OR ${destination}=ANY(destinations))
      AND (${status}='' OR ${status}=ANY(statuses))
  )`;
  // One statement keeps page, totals and filter options on the same snapshot.
  const [result] = await db.$queryRaw<any[]>(sql`${prefix}
    SELECT (SELECT coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb) FROM (
      SELECT * FROM selected ORDER BY CASE WHEN 'Em Transferência'=ANY(statuses) THEN 0 ELSE 1 END, "referenceAt" DESC,trip
      LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
    ) p) AS items,
    count(*)::int AS total, coalesce(sum(documents),0)::int AS documents, sum(volumes)::float8 AS volumes,
    count(*) FILTER(WHERE 'Em Transferência'=ANY(statuses))::int AS "inTransit",
    count(*) FILTER(WHERE inconsistent)::int AS inconsistent,
    min("referenceFrom") AS "referenceFrom", max("referenceAt") AS "referenceAt",
    (SELECT coalesce(jsonb_agg(v ORDER BY v),'[]'::jsonb) FROM (SELECT DISTINCT unnest(destinations) v FROM fleet) options) AS destinations,
    (SELECT coalesce(jsonb_agg(v ORDER BY v),'[]'::jsonb) FROM (SELECT DISTINCT unnest(statuses) v FROM fleet) options) AS statuses
    FROM selected`);
  return { ...result, page, pageSize };
}

export async function outboundTransferDocuments(branch: string, trip: string, q: any = {}) {
  ensure(trip.length > 0 && trip.length <= 160, 'Número da viagem inválido.');
  const { page, pageSize } = paging(q);
  const [result] = await db.$queryRaw<any[]>(sql`${outboundPopulation(branch)}, selected AS (
    SELECT id, data->>'E' AS number, data->>'F' AS series, data->>'G' AS type,
      data->>'AD' AS status, data->>'AE' AS branch, data->>'U' AS destination,
      (data->>'AI')::numeric::float8 AS volumes, reference_at AS "referenceAt"
    FROM trip_documents WHERE trip=${trip}
  ) SELECT count(*)::int AS total,
    (SELECT coalesce(jsonb_agg(to_jsonb(p)),'[]'::jsonb) FROM (
      SELECT * FROM selected ORDER BY number,series,id LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
    ) p) AS items FROM selected`);
  if (!result.total) throw new NotFoundException('Viagem de saída não encontrada nesta filial.');
  return { ...result, page, pageSize };
}
