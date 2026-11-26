import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import fs from 'node:fs';
import path from 'node:path';
import { Actor, authorize } from './access';
import { Queries } from './queries';
import { db } from './db';
import { audit } from './ledger';
import { config } from './config';
import { ensure } from './validation';
import { reportCatalog } from './report-catalog';
import { pdfReport } from './pdf-report';
const labels: Record<string, string> = {
  dispatches: 'Saídas de paletes',
  returns: 'Devoluções conferidas',
  transfers: 'Transferências entre filiais',
  obligations: 'Pendências operacionais',
  balances: 'Saldo devedor por filial',
  stock: 'Estoque de paletes',
  history: 'Histórico de movimentações',
  collections: 'Histórico de cobranças',
  jacks: 'Controle de paleteiras',
  audit: 'Auditoria operacional',
  discrepancies: 'Divergências de recebimento',
  adjustments: 'Inventários e ajustes',
  imports: 'Histórico de importações',
  drivers: 'Cadastro de motoristas',
  vehicles: 'Cadastro de veículos',
  compensations: 'Compensações autorizadas entre filiais',
};
const flatten = (v: any): string =>
  v === null || v === undefined
    ? ''
    : v instanceof Date
      ? v.toLocaleString('pt-BR', { timeZone: 'America/Bahia' })
      : typeof v === 'object'
        ? JSON.stringify(v)
        : String(v);
export class Reports {
  async export(actor: Actor, q: any) {
    const requested = String(q.report || 'dispatches'),
      definition = reportCatalog.find((r) => r.id === requested);
    ensure(definition, 'Relatório desconhecido.');
    authorize(actor, definition.module);
    const report = definition.source;
    q = { ...q };
    if (['driver-pending', 'vehicle-pending', 'carrier-pending'].includes(requested))
      q.kind = 'DRIVER';
    if (requested === 'payables') {
      q.kind = 'BRANCH';
      q.direction = 'OUTBOUND';
    }
    if (requested === 'closed-rps') q.status = 'CLOSED';
    if (requested === 'divergent-rps') q.status = 'DISCREPANCY';
    if (requested === 'in-transit') q.status = 'IN_TRANSIT';
    if (requested === 'open-rps') q.open = 'true';

    authorize(actor, 'reports', 'export');
    const query = new Queries();
    let rows: any[] = [];
    if (report === 'monthly') {
      const result = await query.dashboard(actor, q);
      rows = result.monthly.map((r: any) => ({
        mes: r.date,
        saidas: r.out,
        devolucoes: r.returned,
        transferencias: r.transfers,
        estoque_final: r.stock,
      }));
    } else if (report === 'obligations')
      rows = await query.obligations(actor, { ...q, open: 'true' });
    else if (report === 'balances')
      rows = (await query.branchBalances(actor, q.asOf, q.palletTypeId)).map(
        ({ statement, ...r }) => r,
      );
    else if (report === 'stock')
      rows = (await query.stock(actor)).map((r) => ({
        palletTypeId: r.palletTypeId,
        tipo: r.palletType.name,
        localizacao: r.location,
        quantidade: r.quantity,
      }));
    else {
      let page = 1;
      while (true) {
        const r = await query.list(actor, report, { ...q, page, limit: 100 });
        rows.push(...r.rows);
        if (rows.length >= r.total) break;
        page++;
        ensure(page <= 1000, 'Restrinja o período para exportar no máximo 100 mil registros.');
      }
    }
    if (requested === 'inventory') rows = rows.filter((r) => r.kind === 'INVENTORY');
    if (requested === 'damaged')
      rows = rows.filter((r) => ['QUARANTINE', 'DAMAGED', 'MAINTENANCE'].includes(r.localizacao));
    if (requested === 'lost') rows = rows.filter((r) => r.localizacao === 'LOST');
    if (q.palletTypeId && report === 'stock')
      rows = rows.filter((r) => r.palletTypeId === q.palletTypeId);
    if (['vehicle-pending', 'carrier-pending'].includes(requested)) {
      const grouped = new Map();
      for (const r of rows) {
        const name = requested === 'vehicle-pending' ? r.plate : r.carrier || 'Não informada';
        const item = grouped.get(name) || {
          counterparty: name,
          document: 'Consolidado',
          rps: '',
          palletType: { name: 'Tipos do filtro' },
          confirmed: 0,
          settled: 0,
          pending: 0,
          awaiting: 0,
          days: 0,
        };
        for (const field of ['confirmed', 'settled', 'pending', 'awaiting'])
          item[field] += r[field] || 0;
        item.days = Math.max(item.days, r.days);
        grouped.set(name, item);
      }
      rows = [...grouped.values()];
    }
    if (q.ids) {
      const ids = String(q.ids).split(',');
      rows = rows.filter((r) => ids.includes(r.id));
    }
    if (report === 'returns')
      rows = rows
        .filter((r) => r.status === 'RECEIVED')
        .map((r) => ({
          codigo: r.code,
          rps: r.rps,
          data: r.date,
          situacao: r.status,
          boas: r.allocations.reduce((s: number, a: any) => s + a.good, 0),
          danificadas: r.allocations.reduce((s: number, a: any) => s + a.damaged, 0),
          conferente: r.checker,
        }));
    else if (report === 'dispatches')
      rows = rows.map((r) => ({
        codigo: r.code,
        data: r.date,
        motorista: r.name,
        placa: r.plate,
        documento: r.document,
        entregues: r.quantity,
        devolvidos: r.returned,
        pendentes: r.pending,
        prazo: r.dueDate,
        atrasado: r.overdue ? 'Sim' : 'Não',
        situacao: r.status,
      }));
    else if (report === 'transfers')
      rows = rows.map((r) => ({
        codigo: r.code,
        rps: r.rps,
        origem: r.origin,
        destino: r.destination,
        data: r.date,
        enviados: r.quantity,
        recebidos: r.received,
        pendentes: r.pending,
        situacao: r.status,
      }));
    else if (report === 'obligations')
      rows = rows.map((r) => ({
        codigo: r.document,
        rps: r.rps,
        responsavel: r.counterparty,
        tipo: r.palletType.name,
        confirmados: r.confirmed,
        devolvidos: r.settled,
        pendentes: r.pending,
        aguardando: r.awaiting,
        prazo: r.dueDate,
        dias_atraso: r.days,
      }));
    else if (report === 'balances')
      rows = rows.map((r) => ({
        filial: r.code,
        nome: r.name,
        enviados: r.sent,
        devolvidos: r.returned,
        deve_a_SSA: r.receivable,
        SSA_deve: r.payable,
        vencidos: r.overdue,
        rps_abertas: r.open,
      }));
    const excluded = [
      'passwordHash',
      'mfaSecret',
      'mfaPendingSecret',
      'mfaLastStep',
      'path',
      'permissions',
      'rows',
      'hash',
      'userId',
      'sessionId',
      'palletTypeId',
    ];
    rows = rows.map((r) =>
      Object.fromEntries(
        Object.entries(r)
          .filter(([key]) => !excluded.includes(key))
          .map(([key, v]) => [key, typeof v === 'number' && Number.isFinite(v) ? v : flatten(v)]),
      ),
    );
    const recordCount = rows.length;
    const totals: Record<string, number> = {};
    for (const row of rows)
      for (const [key, value] of Object.entries(row))
        if (typeof value === 'number') totals[key] = (totals[key] || 0) + value;
    const columns = rows.length ? Object.keys(rows[0]) : ['informação'];
    if (!rows.length) rows = [{ informação: 'Nenhum registro para os filtros selecionados.' }];
    const branch = await db.branch.findUniqueOrThrow({ where: { id: actor.branchId } });
    const title = definition.title;
    const meta = `${branch.code} — ${branch.name} • ${actor.name} • ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Bahia' })}`;
    const period = `Período: ${q.from ? new Date(q.from).toLocaleDateString('pt-BR') : 'início'} a ${q.to ? new Date(q.to).toLocaleDateString('pt-BR') : 'atual'} • ${recordCount} registro(s)`;
    let buffer: Buffer, mime: string, ext: string;
    if (q.format === 'pdf') {
      buffer = await pdfReport(title, meta, period, columns, rows, totals);
      mime = 'application/pdf';
      ext = 'pdf';
    } else if (q.format === 'csv') {
      const escape = (v: any) => {
        const value = String(v ?? '');
        const safe = typeof v === 'string' && /^[=+@\-\t\r]/.test(value) ? "'" + value : value;
        return '"' + safe.replaceAll('"', '""') + '"';
      };
      buffer = Buffer.from(
        '\uFEFF' +
          [
            columns.map(escape).join(';'),
            ...rows.map((r) => columns.map((c) => escape(r[c])).join(';')),
          ].join('\r\n'),
      );
      mime = 'text/csv; charset=utf-8';
      ext = 'csv';
    } else {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Relatório');
      ws.addRow([title]);
      ws.addRow([meta]);
      ws.addRow([period]);
      ws.addRow([]);
      ws.addRow(columns);
      for (const row of rows) ws.addRow(columns.map((c) => row[c] ?? ''));
      ws.addRow(columns.map((c, i) => (i === 0 ? 'TOTAL' : (totals[c] ?? ''))));
      ws.getRow(5).font = { bold: true, color: { argb: 'FFE60035' } };
      ws.views = [{ state: 'frozen', ySplit: 5 }];
      ws.columns = columns.map((c, i) => ({
        key: c,
        width: Math.min(45, Math.max(16, c.length + 4)),
      }));
      ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5, column: columns.length } };
      buffer = Buffer.from(await wb.xlsx.writeBuffer());
      mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      ext = 'xlsx';
    }
    await audit(db as any, actor, 'EXPORT', 'reports', report, {
      format: ext,
      count: rows.length,
      filters: q,
    });
    return {
      buffer,
      mime,
      filename: `patrus-${report}-${new Date().toISOString().slice(0, 10)}.${ext}`,
    };
  }
}
