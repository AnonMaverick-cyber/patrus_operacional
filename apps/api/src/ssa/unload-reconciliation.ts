import {db, type Tx} from '../db';

export async function reconcileBennerUnloading(tx:Tx,branch:string,batch:string,reference:Date){
 await tx.$executeRaw`SELECT ssa_reconcile_unloading(${branch}::uuid,${batch}::uuid,${reference}::timestamptz)`;
}

type PendingUnloadDocument = {
 id:string; document:string|null; type:string|null; series:string|null;
 volumes:number; currentBranch:string|null; status:string|null;
};

export async function pendingUnloadDocuments(branch:string,trip:string) {
 // Use the card's published baseline and cutoff; a later trip assignment does not erase a reading.
 return db.$queryRaw<PendingUnloadDocument[]>`
  SELECT d.id, d.data->>'E' AS document, d.data->>'G' AS type, d.data->>'F' AS series,
         m.volumes, d.data->>'AE' AS "currentBranch", d.data->>'AD' AS status
  FROM ssa_unload_progress_current p
  JOIN ssa_unload_baseline_documents m ON (m.branch_id,m.trip,m.baseline_id)=(p.branch_id,p.trip,p.baseline_id)
  JOIN logistics_documents d ON d.id=m.document_id AND d.branch_id=p.branch_id
  WHERE p.branch_id=${branch}::uuid AND p.trip=${trip} AND m.volumes>0
    AND NOT EXISTS (
      SELECT FROM logistics_document_versions v JOIN data_import_batches published ON published.id=v.batch_id
      WHERE v.document_id=m.document_id AND v.reference_at>p.initial_at AND v.reference_at<=p.reference_at
        AND published.status='PUBLISHED' AND published.mode<>'historical' AND NOT v.missing
        AND (v.data->>'AI')::int=m.volumes
        AND ssa_search_text(trim(v.data->>'AE')) ~ '^(ssa|(filial )?salvador( *[-–—] *ssa)?)$'
        AND ssa_search_text(trim(v.data->>'AD')) IN (
          'aguardando conferencia','em conferencia','aguardando distribuicao','aguardando distribuicao agendada',
          'em distribuicao','distribuido','aguardando redistribuicao','aguardando redistribuicao agendada',
          'em transito','aguardando agendamento','pendente','entregue'
        )
    )
  ORDER BY d.data->>'E',d.data->>'F',d.id`;
}
