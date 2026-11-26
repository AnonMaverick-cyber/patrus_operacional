import PDFDocument from 'pdfkit';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config';
export async function pdfReport(
  title: string,
  meta: string,
  period: string,
  columns: string[],
  rows: any[],
  totals: Record<string, number>,
) {
  const pdf = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margins: { top: 100, left: 30, right: 30, bottom: 45 },
    bufferPages: true,
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    pdf.on('data', (c) => chunks.push(c));
    pdf.on('end', () => resolve(Buffer.concat(chunks)));
    pdf.on('error', reject);
  });
  const header = () => {
    const y = pdf.y;
    const logo = path.join(config.root, 'apps/web/public/patrus-logo.png');
    if (fs.existsSync(logo)) pdf.image(logo, 25, 13, { width: 110 });
    pdf.fontSize(15).fillColor('#172033').text(title, 150, 28, { lineBreak: false });
    pdf
      .fontSize(8)
      .text(meta, 150, 52, { lineBreak: false })
      .text(period, 150, 67, { lineBreak: false });
    pdf.y = y;
  };
  pdf.on('pageAdded', header);
  header();
  const details: { id: number; record: string; column: string; value: string }[] = [];
  for (let offset = 0; offset < columns.length; offset += 8) {
    if (offset) pdf.addPage();
    const selected = offset
        ? [columns[0], ...columns.slice(offset, offset + 8)]
        : columns.slice(0, 8),
      width = (pdf.page.width - 60) / selected.length;
    const tableHeader = () => {
      const y = pdf.y;
      selected.forEach((c, i) =>
        pdf
          .fontSize(8)
          .fillColor('#e60035')
          .text(c.replaceAll('_', ' '), 30 + i * width, y, { width: width - 5, height: 28 }),
      );
      pdf.y = y + 33;
    };
    pdf.y = 105;
    tableHeader();
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      const values = selected.map((c) => {
        const value = String(row[c] ?? '');
        if (value.length <= 120) return value;
        const id = details.length + 1;
        details.push({ id, record: String(row[columns[0]] ?? index + 1), column: c, value });
        return `Detalhe ${id} no anexo`;
      });
      pdf.fontSize(8);
      const height = Math.max(
        32,
        ...values.map((v) => pdf.heightOfString(v, { width: width - 6 }) + 12),
      );
      if (pdf.y + height > pdf.page.height - 50) {
        pdf.addPage();
        pdf.y = 105;
        tableHeader();
      }
      const y = pdf.y;
      values.forEach((v, i) =>
        pdf
          .fontSize(8)
          .fillColor('#172033')
          .text(v, 30 + i * width, y, { width: width - 6, height: height - 8 }),
      );
      pdf
        .moveTo(30, y + height - 3)
        .lineTo(pdf.page.width - 30, y + height - 3)
        .strokeColor('#e6e8ee')
        .stroke();
      pdf.y = y + height;
    }
    if (pdf.y > pdf.page.height - 95) {
      pdf.addPage();
      pdf.y = 105;
    }
    const y = pdf.y + 10;
    selected.forEach((c, i) => {
      const value =
        i === 0
          ? 'TOTAL'
          : totals[c] !== undefined
            ? new Intl.NumberFormat('pt-BR').format(totals[c])
            : '';
      pdf
        .fontSize(8)
        .fillColor('#172033')
        .text(value, 30 + i * width, y, { width: width - 5 });
    });
  }
  if (details.length) {
    pdf.addPage();
    pdf.y = 105;
    pdf.fontSize(13).text('Anexo — conteúdo integral dos campos');
    for (const detail of details) {
      if (pdf.y > pdf.page.height - 100) {
        pdf.addPage();
        pdf.y = 105;
      }
      pdf
        .moveDown()
        .fontSize(9)
        .fillColor('#e60035')
        .text(`Detalhe ${detail.id} · ${detail.record} · ${detail.column}`);
      pdf
        .moveDown(0.3)
        .fontSize(8)
        .fillColor('#172033')
        .text(detail.value, { width: pdf.page.width - 60 });
    }
  }
  const range = pdf.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    pdf.switchToPage(i);
    pdf
      .fontSize(7)
      .fillColor('#667085')
      .text(`Patrus Portal Operacional • ${i + 1} / ${range.count}`, 30, pdf.page.height - 29, {
        lineBreak: false,
      });
  }
  pdf.end();
  return done;
}
