import ExcelJS from 'exceljs';
import * as XLS from '@e965/xlsx';
import {Readable} from 'node:stream';
import {csvDelimiter,importFormat} from './import-format';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db, transaction, withEffectiveDate } from './db';
import { Actor, authorize, scope } from './access';
import { ensure, parse, validatePlate } from './validation';
import { audit, stock, code, obligationMovement, critical } from './ledger';
import {
  historyFields,
  historyRequired,
  isHistory,
  historyTarget,
  sourceKey,
  excelDate,
  commitExtended,
} from './import-history';
import {classify,managed,identity,commitIncremental} from './incremental';
import {trackingFields,trackingRequired} from './tracking';
import { Catalog } from './catalog';
const fields: Record<string, string[]> = {
  drivers: ['name', 'registration', 'carrier', 'phone'],
  vehicles: ['plate', 'fleetCode', 'type', 'carrier'],
  'pallet-types': ['code', 'name', 'minimum'],
  branches: ['code', 'name', 'city', 'state', 'email'],
  stock: ['palletCode', 'quantity'],
  'driver-balances': ['driver', 'plate', 'palletCode', 'quantity', 'dueDate', 'document'],
  'branch-balances': ['branchCode', 'palletCode', 'quantity', 'dueDate', 'document'],
};
const required: Record<string, string[]> = {
  drivers: ['name'],
  vehicles: ['plate'],
  'pallet-types': ['code', 'name'],
  branches: ['code', 'name', 'city', 'state'],
  stock: ['palletCode', 'quantity'],
  'driver-balances': ['driver', 'plate', 'palletCode', 'quantity', 'dueDate'],
  'branch-balances': ['branchCode', 'palletCode', 'quantity', 'dueDate'],
};
Object.assign(fields, historyFields);
Object.assign(required, historyRequired);
fields.daily=historyFields.history; required.daily=historyRequired.history;
fields.apisul=trackingFields;required.apisul=trackingRequired;
function value(cell: any): any {
  if (cell instanceof Date) return cell.toISOString();
  if (cell && typeof cell === 'object') {
    if ('result' in cell) return value(cell.result);
    if ('richText' in cell) return cell.richText.map((v: any) => v.text).join('');
    if ('text' in cell) return cell.text;
    return '';
  }
  return typeof cell === 'string' ? cell.trim().slice(0, 1000) : (cell ?? '');
}
async function workbook(file: Express.Multer.File) {
  ensure(file?.buffer,'Selecione uma planilha.');
  const format=importFormat(file.originalname),wb=new ExcelJS.Workbook();
  if(format==='csv'){
    const delimiter=csvDelimiter(file.buffer.subarray(0,8192).toString('utf8'));
    await wb.csv.read(Readable.from([file.buffer]),{sheetName:'CSV',parserOptions:{delimiter},map:v=>v});
    ensure(wb.worksheets[0].rowCount<=10001,'Limite de 10.000 linhas por lote. Divida o CSV.');
    return wb;
  }
  if(format==='xls'){
    try{
      const book=XLS.read(file.buffer,{type:'buffer',cellDates:true,cellNF:true});
      for(const name of book.SheetNames){
        const sheet=book.Sheets[name],target=wb.addWorksheet(name);
        if(!sheet['!ref'])continue;
        const range=XLS.utils.decode_range(sheet['!ref']);
        ensure(range.e.r<=10000&&range.e.c<=255,'Estrutura XLS excede o limite de linhas ou colunas.');
        for(const [address,cell] of Object.entries(sheet)){
          if(!/^[A-Z]+\d+$/.test(address)||cell.t==='e')continue;
          const {r,c}=XLS.utils.decode_cell(address);
          target.getCell(r+1,c+1).value=typeof cell.v==='number'&&/^0+$/.test(String(cell.z))?cell.w:cell.v;
        }
      }
      return wb;
    }catch(error){
      ensure(false,error instanceof Error&&'getStatus' in error?error.message:'Não foi possível ler o arquivo XLS desbloqueado.');
    }
  }
  ensure(
    !file.buffer.subarray(0, 8).equals(Buffer.from('d0cf11e0a1b11ae1', 'hex')),
    'A planilha está criptografada ou no formato legado. Envie uma cópia .xlsx desbloqueada.',
  );
  ensure(file.buffer[0] === 0x50 && file.buffer[1] === 0x4b, 'Arquivo Excel inválido.');
  const archive = await require('unzipper')
    .Open.buffer(file.buffer)
    .catch(() => null);
  ensure(
    archive &&
      archive.files.length < 5000 &&
      archive.files.reduce((s: number, f: any) => s + Number(f.uncompressedSize || 0), 0) <=
        100 * 1024 * 1024,
    'Planilha excede o limite seguro de descompactação.',
  );
  try {
    await wb.xlsx.load(file.buffer as any);
  } catch {
    ensure(false, 'Não foi possível ler a planilha. Verifique o formato e a proteção do arquivo.');
  }
  return wb;
}
export class Imports {
  async sheets(actor: Actor, file: Express.Multer.File, headerRow = 1) {
    authorize(actor, 'imports', 'import');
    ensure(
      Number.isInteger(headerRow) && headerRow > 0 && headerRow <= 1000,
      'Linha de cabeçalho inválida.',
    );
    const wb = await workbook(file);
    return {
      filename: file.originalname,
      sheets: wb.worksheets.map((s) => ({
        name: s.name,
        rows: s.actualRowCount,
        columns: s.columnCount,
        preview:
          s
            .getRows(headerRow, Math.min(Math.max(1, s.rowCount - headerRow + 1), 6))
            ?.map((r) => (r.values as any[]).slice(1).map(value)) || [],
      })),
      fields,
      required,
    };
  }
  async preview(actor: Actor, file: Express.Multer.File, input: any) {
    authorize(actor, 'imports', 'import');
    const data = parse(
      z.object({
        sheet: z.string(),
        target: z.enum(Object.keys(fields) as [string, ...string[]]),
        mapping: z.string(),
        cutoff: z.string().optional(),
        headerRow: z.coerce.number().int().min(1).max(1000).default(1),
        effectiveDate: z.coerce.date().optional(),
      }),
      input,
    );
    let mapping: Record<string, number>;
    try {
      mapping = JSON.parse(data.mapping);
    } catch {
      ensure(false, 'Mapeamento inválido.');
    }
    ensure(
      required[data.target].every((f) => Number.isInteger(mapping[f]) && mapping[f] >= 0),
      'Associe todas as colunas obrigatórias.',
    );
    const wb = await workbook(file);
    const sheet = wb.getWorksheet(data.sheet);
    ensure(sheet, 'Aba não encontrada.');
    ensure(sheet.rowCount <= 10001, 'Limite de 10.000 linhas por lote. Divida a planilha.');
    const mode = data.target==='daily'?'DAILY':isHistory(data.target)
      ? 'HISTORY'
      : data.target === 'stock'
        ? 'BASE_STOCK'
        : ['driver-balances', 'branch-balances', 'branch-payables'].includes(data.target)
          ? 'OPENING'
          : 'CATALOG';
    const cutoff = mode !== 'CATALOG' ? new Date(data.cutoff || '') : null;
    ensure(
      mode === 'CATALOG' || (cutoff && !isNaN(+cutoff) && new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bahia'}).format(cutoff) <= new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bahia'}).format(new Date())),
      'Defina uma data de corte válida, sem data futura.',
    );
    const rows: any[] = [];
    const errors: any[] = [];
    const seen = new Set<string>();
    for (let row = data.headerRow + 1; row <= sheet.rowCount; row++) {
      const values = (sheet.getRow(row).values as any[]).slice(1).map(value);
      if (!values.some((v) => v !== '')) continue;
      const mapped: any = {};
      for (const f of fields[data.target])
        if (Number.isInteger(mapping[f]) && mapping[f] >= 0) mapped[f] = values[mapping[f]] ?? '';
      const rowErrors: string[] = [];
      const rowTarget =
        ['history','daily'].includes(data.target)
          ? historyTarget(
              String(mapped.operation || '')
                .trim()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .toUpperCase(),
            )
          : data.target;
      if (['history','daily'].includes(data.target) && (!isHistory(rowTarget) || rowTarget === 'history'))
        rowErrors.push(
          'Operação inválida: use SAIDA, RETORNO, TRANSFERENCIA, RECEBIMENTO ou RETORNO_FILIAL',
        );
      if (['history','daily'].includes(data.target)) mapped.operation = rowTarget;
      const rowRequired = required[rowTarget] || required[data.target];
      for (const f of rowRequired)
        if (mapped[f] === '' || mapped[f] === undefined) rowErrors.push(`Campo ${f} obrigatório`);
      if (mapped.name) mapped.name = String(mapped.name).trim().replace(/\s+/g, ' ');
      if (mapped.driver) mapped.driver = String(mapped.driver).trim().replace(/\s+/g, ' ');
      for (const f of ['code', 'branchCode', 'palletCode'])
        if (mapped[f]) mapped[f] = String(mapped[f]).trim().toUpperCase();
      if (mapped.plate)
        try {
          mapped.plate = validatePlate(String(mapped.plate));
        } catch {
          rowErrors.push('Placa inválida');
        }
      for (const f of ['tractor', 'trailer'])
        if (mapped[f])
          try {
            mapped[f] = validatePlate(String(mapped[f]));
          } catch {
            rowErrors.push(`Placa ${f} inválida`);
          }
      for (const f of ['date', 'rpsDate', 'maintenanceDue','departedAt','observedAt'])
        if (mapped[f])
          try {
            mapped[f] = excelDate(mapped[f], Boolean(wb.properties.date1904));
          } catch {
            rowErrors.push(`Data ${f} inválida`);
          }
      if (mapped.date && cutoff && new Date(mapped.date) > cutoff)
        rowErrors.push('Data da movimentação posterior à data de corte');
      for (const f of ['quantity', 'minimum', 'good', 'damaged', 'received', 'capacity'])
        if (mapped[f] !== undefined) {
          if (mapped[f] === '' && !rowRequired.includes(f)) {
            delete mapped[f];
            continue;
          }
          mapped[f] = Number(mapped[f]);
          if (
            !Number.isSafeInteger(mapped[f]) ||
            mapped[f] < (['quantity', 'capacity'].includes(f) ? 1 : 0)
          )
            rowErrors.push(`Quantidade ${f} inválida`);
        }
      if (mapped.dueDate)
        try {
          mapped.dueDate = excelDate(mapped.dueDate, Boolean(wb.properties.date1904));
        } catch {
          rowErrors.push('Data inválida');
        }
      if (mapped.date && mapped.dueDate && new Date(mapped.dueDate) < new Date(mapped.date))
        rowErrors.push('Prazo anterior à saída');
      if (mapped.status && data.target!=='apisul') {
        const states: Record<string, string> = {
          DISPONÍVEL: 'AVAILABLE',
          'EM USO': 'IN_USE',
          'EM UTILIZAÇÃO': 'IN_USE',
          'EM MANUTENÇÃO': 'MAINTENANCE',
          'AGUARDANDO PEÇAS': 'WAITING_PARTS',
          EMPRESTADA: 'LOANED',
          INDISPONÍVEL: 'UNAVAILABLE',
          BAIXADA: 'RETIRED',
          'EM TRÂNSITO': 'IN_TRANSIT', AVARIADA:'DAMAGED', INATIVA:'RETIRED','PENDENTE DE DEVOLUÇÃO':'PENDING_RETURN',
          RECEBIDO: 'RECEIVED',
        };
        mapped.status =
          states[String(mapped.status).toUpperCase()] || String(mapped.status).toUpperCase();
      }
      if (mapped.direction) mapped.direction = String(mapped.direction).toUpperCase();
      const signature = managed(data.target)?identity(data.target,mapped):sourceKey(rowTarget, mapped);
      if (seen.has(signature)) rowErrors.push('Registro duplicado neste arquivo');
      seen.add(signature);
      if (
        !managed(data.target) && await db.importRecord.findUnique({
          where: { branchId_sourceKey: { branchId: actor.branchId, sourceKey: signature } },
        })
      )
        rowErrors.push('Registro já importado anteriormente, mesmo em outro arquivo');
      if (mode !== 'CATALOG' && mapped.palletCode) {
        if (!(await db.palletType.findUnique({ where: { code: mapped.palletCode || '' } })))
          rowErrors.push('Tipo de palete deve ser cadastrado antes da migração');
        if (['driver-balances', 'dispatch-history', 'return-history'].includes(rowTarget)) {
          const matches = await db.driver.count({
            where: {
              branchId: actor.branchId,
              name: { equals: mapped.driver || '', mode: 'insensitive' },
              active: true,
            },
          });
          if (matches !== 1) rowErrors.push('Motorista inexistente ou nome ambíguo');
          if (
            mapped.plate &&
            !(await db.vehicle.findFirst({
              where: { branchId: actor.branchId, plate: mapped.plate || '', active: true },
            }))
          )
            rowErrors.push('Veículo deve ser cadastrado antes da migração');
        }
        if (
          [
            'branch-balances',
            'branch-payables',
            'transfer-history',
            'transfer-return-history',
          ].includes(rowTarget)
        ) {
          const b = await db.branch.findUnique({ where: { code: mapped.branchCode || '' } });
          if (!b || (b.id === actor.branchId && rowTarget !== 'transfer-history'))
            rowErrors.push('Filial inválida');
        }
      }
      let review:any;
      if(managed(data.target)&&!rowErrors.length)try{
        review=await classify(db,actor,data.target,mapped);
        if(review.state==='ERROR')rowErrors.push(review.reason);
      }catch(e:any){rowErrors.push(e.getStatus?.()===400?e.message:'Dados incompatíveis com o cadastro.');}
      rows.push({ row, data: mapped, valid: rowErrors.length === 0, ...(review?{review}:{}),identity:signature });
      for (const message of rowErrors) errors.push({ row, message });
    }
    if(managed(data.target)){
      const conflicts=new Set(rows.filter(r=>errors.some(e=>e.row===r.row&&e.message==='Registro duplicado neste arquivo')).map(r=>r.identity));
      for(const r of rows)if(conflicts.has(r.identity)&&r.valid){r.valid=false;errors.push({row:r.row,message:'Identificador repetido em outra linha do arquivo.'});}
    }
    const hash = createHash('sha256').update(file.buffer).digest('hex');
    const existing = await db.importBatch.findUnique({
      where: {
        branchId_hash_sheet_target: {
          branchId: actor.branchId,
          hash,
          sheet: data.sheet,
          target: data.target,
        },
      },
    });
    ensure(
      existing?.status !== 'COMMITTED',
      'Este arquivo e esta aba já foram importados para o módulo.',
    );
    ensure(existing?.status!=='REVERTED','Arquivo já revertido. Crie um novo lote após conciliação.');
    const stored = {
      filename: file.originalname,
      hash,
      sheet: data.sheet,
      target: data.target,
      mapping,
      rows,
      errors,
      mode,
      cutoff,
      headerRow: data.headerRow,
      effectiveDate: data.effectiveDate || cutoff,
      userId: actor.id,
      branchId: actor.branchId,
    };
    const batch = await db.importBatch.upsert({
      where: {
        branchId_hash_sheet_target: {
          branchId: actor.branchId,
          hash,
          sheet: data.sheet,
          target: data.target,
        },
      },
      create: stored,
      update: { ...stored, status: 'PREVIEW' },
    });
    return {
      ...batch,
      rows: rows.slice(0, 100),
      valid: rows.filter((r) => r.valid).length,
      total: rows.length,
      summary:{new:rows.filter(r=>r.valid&&(!r.review||r.review.state==='NEW')).length,updated:rows.filter(r=>r.valid&&r.review?.state==='UPDATED').length,duplicates:rows.filter(r=>r.valid&&r.review?.state==='DUPLICATE').length,inconsistent:rows.filter(r=>!r.valid).length},
    };
  }
  async commit(actor: Actor, id: string, skipInvalid: boolean, key: string) {
    authorize(actor, 'imports', 'approve');
    return critical(actor, key, { action: 'import', id, skipInvalid }, async (tx) => {
      const batch = await tx.importBatch.findUniqueOrThrow({ where: { id } });
      return withEffectiveDate(batch.effectiveDate || batch.cutoff || new Date(), async () => {
        scope(actor, batch.branchId);
        ensure(batch.status === 'PREVIEW', 'Importação já processada.');
        const rows = batch.rows as any[];
        ensure(
          skipInvalid || rows.every((r) => r.valid),
          'Corrija os erros ou autorize ignorar linhas inválidas.',
        );
        if (batch.mode === 'OPENING' || batch.mode === 'HISTORY') {
          const migration = await tx.setting.findUnique({
            where: { key: `migration:${actor.branchId}` },
          });
          const settings: any = migration?.value;
          ensure(
            !settings ||
              (settings.mode === batch.mode && settings.cutoff === batch.cutoff?.toISOString()),
            'Modo ou data de corte incompatível. Não misture saldos consolidados e histórico das mesmas obrigações.',
          );
          await tx.setting.upsert({
            where: { key: `migration:${actor.branchId}` },
            create: {
              key: `migration:${actor.branchId}`,
              value: { mode: batch.mode, cutoff: batch.cutoff!.toISOString() },
            },
            update: {},
          });
        }
        if (managed(batch.target)||Object.prototype.hasOwnProperty.call(historyFields, batch.target)) {
          if(batch.target==='daily'){
            const setup:any=(await tx.setting.findUnique({where:{key:'migration:'+actor.branchId}}))?.value;
            if(setup?.mode==='OPENING')ensure(rows.every(r=>!r.valid||r.review?.state==='DUPLICATE'||new Date(r.data.date)>new Date(setup.cutoff)),'Datas abrangidas pelos saldos de implantação exigem conciliação.');
          }
          const imported = managed(batch.target)?await commitIncremental(tx,actor,batch,rows):await commitExtended(tx, actor, batch, rows);
          await tx.importBatch.update({
            where: { id },
            data: { status: 'COMMITTED', imported, committedAt: new Date() },
          });
          await audit(tx, actor, 'IMPORT', 'imports', id, {
            filename: batch.filename,
            hash: batch.hash,
            imported,
            mode: batch.mode,
            cutoff: batch.cutoff,
          });
          return { id, imported, skipped: rows.length - imported };
        }
        let imported = 0;
        for (const row of rows.filter((r) => r.valid)) {
          const d = row.data;
          const recordKey = sourceKey(batch.target, d);
          if (
            await tx.importRecord.findUnique({
              where: { branchId_sourceKey: { branchId: actor.branchId, sourceKey: recordKey } },
            })
          )
            continue;
          let targetId: string | undefined;
          if (['drivers', 'vehicles', 'branches', 'pallet-types'].includes(batch.target)) {
            const model = (
              {
                drivers: 'driver',
                vehicles: 'vehicle',
                branches: 'branch',
                'pallet-types': 'palletType',
              } as any
            )[batch.target];
            const where =
              batch.target === 'drivers'
                ? { branchId: actor.branchId, name: { equals: d.name, mode: 'insensitive' } }
                : batch.target === 'vehicles'
                  ? { plate: d.plate }
                  : { code: d.code };
            if (await (tx as any)[model].findFirst({ where })) continue;
            const data = {
              ...d,
              ...(['drivers', 'vehicles'].includes(batch.target)
                ? { branchId: actor.branchId }
                : {}),
            };
            const created = await new Catalog().save(actor, batch.target, data);
            targetId = created.id;
          } else {
            const pt = await tx.palletType.findUniqueOrThrow({ where: { code: d.palletCode } });
            if (batch.target === 'stock') {
              ensure(
                !(await tx.stockMovement.count({
                  where: { branchId: actor.branchId, palletTypeId: pt.id, location: 'AVAILABLE' },
                })),
                'Estoque já movimentado. Use ajuste formal, não saldo inicial.',
              );
              await stock(
                tx,
                actor,
                actor.branchId,
                pt.id,
                'AVAILABLE',
                d.quantity,
                'MIGRATION_OPENING',
                batch.id,
                `Implantação: corte ${batch.cutoff!.toISOString()}`,
              );
            } else {
              const kind = batch.target === 'driver-balances' ? 'DRIVER' : 'BRANCH';
              let counterpartyId: string, itemId: string, documentId: string;
              if (kind === 'DRIVER') {
                const driver = await tx.driver.findFirstOrThrow({
                  where: {
                    branchId: actor.branchId,
                    name: { equals: d.driver, mode: 'insensitive' },
                  },
                });
                const vehicle = await tx.vehicle.findUniqueOrThrow({ where: { plate: d.plate } });
                const doc = await tx.dispatch.create({
                  data: {
                    code: await code(tx, actor.branchId, 'SAI'),
                    branchId: actor.branchId,
                    driverId: driver.id,
                    vehicleId: vehicle.id,
                    date: batch.cutoff!,
                    dueDate: new Date(d.dueDate),
                    document: d.document || '',
                    checker: actor.name,
                    notes: 'SALDO DE IMPLANTAÇÃO — histórico detalhado não migrado.',
                    userId: actor.id,
                    items: { create: { palletTypeId: pt.id, quantity: d.quantity } },
                  },
                  include: { items: true },
                });
                documentId = doc.id;
                itemId = doc.items[0].id;
                counterpartyId = driver.id;
              } else {
                const branch = await tx.branch.findUniqueOrThrow({ where: { code: d.branchCode } });
                const c = await code(tx, actor.branchId, 'TRF');
                const doc = await tx.transfer.create({
                  data: {
                    code: c,
                    originId: actor.branchId,
                    destinationId: branch.id,
                    rps: d.document || `IMPLANTACAO-${c}`,
                    rpsDate: batch.cutoff!,
                    date: batch.cutoff!,
                    dueDate: new Date(d.dueDate),
                    driver: 'Saldo de implantação',
                    tractor: '',
                    trailer: '',
                    checker: actor.name,
                    userId: actor.id,
                    status: 'OPEN',
                    notes: 'SALDO DE IMPLANTAÇÃO — histórico detalhado não migrado.',
                    items: {
                      create: { palletTypeId: pt.id, quantity: d.quantity, received: d.quantity },
                    },
                  },
                  include: { items: true },
                });
                documentId = doc.id;
                itemId = doc.items[0].id;
                counterpartyId = branch.id;
              }
              const o = await tx.obligation.create({
                data: {
                  branchId: actor.branchId,
                  counterpartyId,
                  kind,
                  documentId,
                  itemId,
                  palletTypeId: pt.id,
                  original: d.quantity,
                  dueDate: new Date(d.dueDate),
                },
              });
              targetId = documentId;
              await obligationMovement(tx, actor, o, d.quantity, 0, batch.id, 'MIGRATION_OPENING');
              await stock(
                tx,
                actor,
                actor.branchId,
                pt.id,
                kind === 'DRIVER' ? 'DRIVER' : 'EXTERNAL',
                d.quantity,
                'MIGRATION_OPENING',
                batch.id,
              );
            }
          }
          await tx.importRecord.create({
            data: { branchId: actor.branchId, batchId: batch.id, sourceKey: recordKey, targetId },
          });
          imported++;
        }
        await tx.importBatch.update({
          where: { id },
          data: { status: 'COMMITTED', imported, committedAt: new Date() },
        });
        await audit(tx, actor, 'IMPORT', 'imports', id, {
          filename: batch.filename,
          hash: batch.hash,
          imported,
          skipped: rows.length - imported,
          cutoff: batch.cutoff,
        });
        return { id, imported, skipped: rows.length - imported };
      });
    });
  }
}
