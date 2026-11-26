import { Tx } from '../db';
import { StageRow } from './import-reader';

// The detailed Benner export repeats the document for each invoice. Only the
// fields belonging to that invoice may differ. A different corporate status,
// driver, vehicle, etc. remains a blocking conflict, never a last-row winner.
const invoiceFields = ['AF', 'AG', 'AH', 'AI', 'AJ', 'AK'];
const invoiceExtras = ['SERIE NF', 'NUMERO PEDIDO'];
export async function consolidateInvoices(tx: Tx, batch: string) {
  const repeated = await tx.$queryRaw<
    { composite_key: string }[]
  >`SELECT composite_key FROM data_import_staging WHERE batch_id=${batch}::uuid GROUP BY composite_key HAVING count(*)>1`;
  let mergedRows = 0,
    mergedDocuments = 0;
  const common = (r: StageRow) =>
    JSON.stringify({
      access: r.access_key,
      data: Object.fromEntries(Object.entries(r.data).filter(([k]) => !invoiceFields.includes(k))),
      extra: Object.fromEntries(
        Object.entries(r.source_extra || {}).filter(([k]) => !invoiceExtras.includes(k)),
      ),
    });
  for (let start = 0; start < repeated.length; start += 100) {
    const keys = repeated.slice(start, start + 100).map((group) => group.composite_key);
    const candidates = await tx.$queryRaw<
      StageRow[]
    >`SELECT row_no,composite_key,access_key,data,source_fields,source_extra FROM data_import_staging
    WHERE batch_id=${batch}::uuid AND composite_key=ANY(${keys}::text[]) ORDER BY row_no`;
    const byKey = new Map<string, StageRow[]>();
    for (const candidate of candidates) {
      const rows = byKey.get(candidate.composite_key) || [];
      rows.push(candidate);
      byKey.set(candidate.composite_key, rows);
    }
    const updates: {
      row_no: number;
      data: StageRow['data'];
      source_extra: StageRow['source_extra'];
    }[] = [];
    const remove: number[] = [];
    for (const rows of byKey.values()) {
      const invoices = rows.map((r) =>
        JSON.stringify([r.data.AJ, (r.source_extra?.['SERIE NF'] as any)?.value ?? null]),
      );
      if (
        rows.some((r) => !r.data.AJ) ||
        new Set(invoices).size !== rows.length ||
        new Set(rows.map(common)).size !== 1
      )
        continue;
      const data = { ...rows[0].data };
      for (const key of ['AF', 'AG', 'AH', 'AI'])
        data[key] = rows.some((r) => r.data[key] == null)
          ? null
          : rows.reduce((s, r) => s + Number(r.data[key]), 0);
      data.AJ = [...new Set(rows.map((r) => String(r.data.AJ)))].join(', ');
      const dates = rows
        .map((r) => r.data.AK)
        .filter((v): v is string => typeof v === 'string')
        .sort();
      data.AK = dates[0] ?? null;
      const extra = {
        ...rows[0].source_extra,
        invoiceLines: {
          label: 'Notas fiscais do documento',
          value: rows.map((r) => ({
            row: r.row_no,
            data: Object.fromEntries(invoiceFields.map((k) => [k, r.data[k]])),
            extra: Object.fromEntries(invoiceExtras.map((k) => [k, r.source_extra?.[k] ?? null])),
          })),
        },
      };
      updates.push({ row_no: rows[0].row_no, data, source_extra: extra });
      for (const row of rows.slice(1)) remove.push(row.row_no);
      mergedRows += rows.length - 1;
      mergedDocuments++;
    }
    if (!updates.length) continue;
    await tx.$executeRaw`UPDATE data_import_staging s SET data=patch.data,source_extra=patch.source_extra
    FROM jsonb_to_recordset(${JSON.stringify(updates)}::jsonb) patch(row_no int,data jsonb,source_extra jsonb)
    WHERE s.batch_id=${batch}::uuid AND s.row_no=patch.row_no`;
    await tx.$executeRaw`DELETE FROM data_import_staging WHERE batch_id=${batch}::uuid AND row_no=ANY(${remove}::int[])`;
  }
  return { invoiceRowsConsolidated: mergedRows, documentsWithInvoices: mergedDocuments };
}
