/* Exportação em CSV e em XLSX, sem dependência. */
import { deflateRawSync } from 'node:zlib';
const grade = r => (r.tipo === 'lista' ? [['Código', ...r.colunas.map(x => x.nome)], ...r.linhas.map(l => [l.codigo, ...l.celulas.map((x, i) => (r.colunas[i].tipo === 'numero' && typeof x.v === 'number' ? x.v : x.t))])]
  : r.tipo === 'numero' ? [['Valor'], [r.valor]] : [[r.eixo.nome, ...r.series.map(s => s.nome)], ...r.categorias.map((k, i) => [k.nome, ...r.series.map(s => s.valores[i])])]);
/* Texto que a planilha leria como fórmula ganha um apóstrofo. */
export function csv(r) {
  const c = x => { if (typeof x === 'number') return String(x).replace('.', ','); let s = String(x ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[";\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
  return '\uFEFF' + grade(r).map(l => l.map(c).join(';')).join('\r\n');
}
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = b => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
function zip(arqs) {
  const partes = [], centro = []; let pos = 0;
  for (const [nome, texto] of arqs) {
    const n = Buffer.from(nome), d = Buffer.from(texto), z = deflateRawSync(d), h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8); h.writeUInt16LE(0x5c21, 12); h.writeUInt32LE(crc(d), 14); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); h.copy(c, 6, 4, 30); c.writeUInt32LE(pos, 42);
    partes.push(h, n, z); centro.push(c, n); pos += 30 + n.length + z.length;
  }
  const dir = Buffer.concat(centro), f = Buffer.alloc(22); f.writeUInt32LE(0x06054b50, 0); f.writeUInt16LE(arqs.length, 8); f.writeUInt16LE(arqs.length, 10); f.writeUInt32LE(dir.length, 12); f.writeUInt32LE(pos, 16);
  return Buffer.concat([...partes, dir, f]);
}
const xml = s => String(s ?? '').replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).slice(0, 32000);
export function xlsx(r) {
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', O = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', P = 'http://schemas.openxmlformats.org/package/2006';
  const g = grade(r), linhas = g.map((l, i) => `<row>${l.map(v => (typeof v === 'number' ? `<c><v>${v}</v></c>` : `<c t="inlineStr"${i ? '' : ' s="1"'}><is><t xml:space="preserve">${xml(v)}</t></is></c>`)).join('')}</row>`).join('');
  return zip([
    ['[Content_Types].xml', `${X}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="r1" Type="${O}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${X}<workbook xmlns="${M}" xmlns:r="${O}"><sheets><sheet name="Dados" sheetId="1" r:id="r1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="r1" Type="${O}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Type="${O}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${X}<styleSheet xmlns="${M}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>`],
    ['xl/worksheets/sheet1.xml', `${X}<worksheet xmlns="${M}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="${Math.max(1, g[0].length)}" width="24" customWidth="1"/></cols><sheetData>${linhas}</sheetData></worksheet>`],
  ]);
}
