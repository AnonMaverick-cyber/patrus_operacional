import { parse as parseCsv } from '@fast-csv/parse';
import { randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Actor } from '../access';
import { ensure } from '../validation';
import { mapHeaders, type SchedulingAlias, type SchedulingProfile } from './scheduling-imports-layout';
import { logisticsLayout, normalizeHeader } from './import-layout';
import { columns, headers } from './import-reader';
import { enqueue, uploadDirectory } from './import-service';

// Excel's clipboard contains displayed text, including quoted multiline cells.
// Only translate formatted dates and measures. Identifiers stay text end to end.
function clipboardCsv(aliases:SchedulingAlias[]) {
 return async function* convert(rows: AsyncIterable<string[]>) {
  let layout: ReturnType<typeof logisticsLayout> | undefined;
  let header: string[] = [];
  let line = 0;
  for await (const cells of rows) {
    line++;
    if (!cells.some(cell => cell.trim())) continue;
    if (!layout) {
      header = cells.slice();
      layout = logisticsLayout(mapHeaders(header,aliases), headers, columns);
    } else if (!header.every((label, i) => normalizeHeader(label) === normalizeHeader(cells[i]))) {
      for (const field of ['V', 'W', 'X', 'Y', 'AK', 'AM', 'AZ', 'BE']) {
        const index = layout.map.get(field);
        if (index === undefined || !cells[index]) continue;
        const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(cells[index].trim());
        if (match) {
          const [, day, month, year, hour = '0', minute = '00', second = '00'] = match;
          const fullYear = year.length === 4 ? year : (Number(year) < 30 ? '20' : '19') + year;
          cells[index] = fullYear + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0')
            + 'T' + hour.padStart(2, '0') + ':' + minute + ':' + second;
        }
      }
      for (const field of ['AA','AB','AF','AG','AH','AI','AR','AS','AT','AU','AV']) {
        const index = layout.map.get(field);
        if (index === undefined) continue;
        const value = cells[index]?.trim();
        if (value && /^[+-]?\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(value))
          cells[index] = value.replaceAll('.', '');
      }
      for (const field of ['E','F','J','M','O','Q','AJ','BK']) {
        const index = layout.map.get(field);
        ensure(index === undefined || !/^[+-]?\d+(?:[.,]\d+)?e[+-]?\d+$/i.test(cells[index]?.trim() || ''),
          'Linha ' + line + ': identificador em notação científica. Copie o valor completo como texto.');
      }
    }
    yield cells.map(cell => '"' + cell.replaceAll('"','""') + '"').join(';') + '\r\n';
  }
  ensure(layout, 'Cole o cabeçalho e as linhas do Excel.');
}

}

export type SchedulingSubmission = {
  mode:'incremental'|'full'|'historical'; confirmFullCoverage?:string; coverageFrom?:string; coverageTo?:string;
};
export function queueSchedulingFile(actor:Actor,file:{path:string;originalname:string},reference:Date,
  submission:SchedulingSubmission,template?:SchedulingProfile) {
  return enqueue(actor,file,reference,submission.mode,/\.xlsx$/i.test(file.originalname) ? 'DADOS' : undefined,
    false,submission.confirmFullCoverage==='true',{referenceSource:'declared',reviewRequired:true,template,
      coverageFrom:submission.coverageFrom,coverageTo:submission.coverageTo});
}

export async function previewSchedulingPaste(actor: Actor, input: string, reference: Date, submission:SchedulingSubmission={mode:'incremental'}, template?:SchedulingProfile) {
  const csv = path.join(uploadDirectory, 'upload-' + randomUUID());
  try {
    await pipeline(createReadStream(input), parseCsv({ delimiter: '\t' }), clipboardCsv(template?.aliases ?? []),
      createWriteStream(csv, { flags: 'wx', mode: 0o600 }));
    return await queueSchedulingFile(actor, { path: csv, originalname: 'Colagem de agendamentos.csv' },
      reference, submission, template);
  } finally {
    await rm(csv, { force: true });
  }
}
