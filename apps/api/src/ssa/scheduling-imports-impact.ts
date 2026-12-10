import { Prisma } from '@prisma/client';
import type { Tx } from '../db';

export async function schedulingImpact(tx:Tx,id:string,sourcePatch:Prisma.Sql) {
  // Limit displayed identifiers, but count the entire declared coverage.
  const [impact] = await tx.$queryRaw<{absent:number;examples:{kind:string;number:string;row_no:number|null}[]}[]>`
    WITH batch AS (SELECT * FROM data_import_batches WHERE id=${id}::uuid),
    changes AS (
      SELECT s.row_no,s.data->>'E' AS number,CASE
        WHEN d.id IS NULL OR NOT d.active THEN 'inserted'
        WHEN d.reference_at>b.reference_at THEN 'older'
        WHEN (d.data||${sourcePatch},d.extra||s.source_extra) IS DISTINCT FROM (d.data,d.extra) THEN 'changed'
        ELSE 'unchanged' END kind
      FROM batch b JOIN data_import_staging s ON s.batch_id=b.id LEFT JOIN logistics_documents d ON d.id=s.document_id
      UNION ALL
      SELECT NULL,d.data->>'E','absent' FROM batch b JOIN logistics_documents d ON d.branch_id=b.branch_id
      WHERE b.mode='full' AND d.active AND NOT d.missing AND d.reference_at<=b.reference_at
      AND (b.coverage_from IS NULL OR left(d.data->>'V',10) BETWEEN b.coverage_from::text AND b.coverage_to::text)
      AND NOT EXISTS (SELECT FROM data_import_staging s WHERE s.batch_id=b.id AND s.document_id=d.id)
    ), ranked AS (SELECT *,row_number() OVER (PARTITION BY kind ORDER BY row_no,number) AS pos FROM changes)
    SELECT count(*) FILTER (WHERE kind='absent')::int AS absent,
      coalesce(jsonb_agg(jsonb_build_object('kind',kind,'number',number,'row_no',row_no) ORDER BY kind,pos)
        FILTER (WHERE pos<=3),'[]'::jsonb) AS examples FROM ranked`;
  return impact;
}
