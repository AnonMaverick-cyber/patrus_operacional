import { expect, it } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import ExcelJS from 'exceljs';

it('preserves streaming XLSX values and styles with the updated ZIP dependencies', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'patrus-xlsx-'));
  try {
    const filename = path.join(dir, 'export.xlsx');
    const writer = new ExcelJS.stream.xlsx.WorkbookWriter({
      filename, useStyles: true, useSharedStrings: true,
    });
    const sheet = writer.addWorksheet('Operação');
    sheet.columns = [{ key: 'document' }, { key: 'volumes' }];
    sheet.getColumn(1).numFmt = '@';
    for (let i = 0; i < 2000; i++) sheet.addRow({ document: '000' + i, volumes: i }).commit();
    await writer.commit();
    const reader = new ExcelJS.stream.xlsx.WorkbookReader(filename, {
      worksheets: 'emit', sharedStrings: 'cache', styles: 'cache',
    });
    let rows = 0;
    for await (const worksheet of reader) {
      expect(worksheet.name).toBe('Operação');
      for await (const row of worksheet) {
        expect(row.getCell(1).value).toBe('000' + rows);
        expect(row.getCell(1).numFmt).toBe('@');
        expect(row.getCell(2).value).toBe(rows++);
      }
    }
    expect(rows).toBe(2000);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('archiver respects absolute ignores inside directories containing braces', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'patrus-{glob}-'));
  try {
    await mkdir(path.join(dir, 'private'));
    await writeFile(path.join(dir, 'private', 'secret.txt'), 'private');
    await writeFile(path.join(dir, 'public.txt'), 'public');
    const fromExcel = createRequire(require.resolve('exceljs'));
    const fromArchiver = createRequire(fromExcel.resolve('archiver'));
    const utils = fromArchiver('archiver-utils');
    const matches = utils.file.expand({
      cwd: dir, ignore: [path.join(dir, 'private', '**').replace(/\\/g, '/')],
    }, '**/*.txt');
    expect(matches).toEqual(['public.txt']);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
