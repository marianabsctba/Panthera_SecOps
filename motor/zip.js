/* ZIP mínimo: escreve planilha e documento, e lê modelo do Word com limite de tamanho. */
import { deflateRawSync, inflateRawSync } from 'node:zlib';
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = b => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
/* Cada item é [nome, conteúdo]. Um item lido por abrirZip volta como está, sem comprimir de novo. */
export function zip(arqs) {
  const partes = [], centro = []; let pos = 0;
  for (const [nome, o] of arqs) {
    const pronto = o?.bruto ? o : null, d = pronto ? null : Buffer.from(o), z = pronto ? o.bruto : deflateRawSync(d), n = Buffer.from(nome), h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(pronto ? o.metodo : 8, 8); h.writeUInt16LE(0x5c21, 12); h.writeUInt32LE(pronto ? o.crc : crc(d), 14); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(pronto ? o.tamanho : d.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); h.copy(c, 6, 4, 30); c.writeUInt32LE(pos, 42);
    partes.push(h, n, z); centro.push(c, n); pos += 30 + n.length + z.length;
  }
  const dir = Buffer.concat(centro), f = Buffer.alloc(22); f.writeUInt32LE(0x06054b50, 0); f.writeUInt16LE(arqs.length, 8); f.writeUInt16LE(arqs.length, 10); f.writeUInt32LE(dir.length, 12); f.writeUInt32LE(pos, 16);
  return Buffer.concat([...partes, dir, f]);
}
/* Lê o índice do fim do arquivo. Confere tamanho e soma de cada parte: arquivo que incha além do limite é recusado. */
export function abrirZip(b, { maxItens = 1000, maxItem = 20e6, maxTotal = 60e6 } = {}) {
  const ruim = m => { throw new Error(m); }; let f = b.length - 22; while (f >= 0 && f > b.length - 65558 && b.readUInt32LE(f) !== 0x06054b50) f--;
  if (f < 0 || b.readUInt32LE(f) !== 0x06054b50) ruim('o arquivo não é um ZIP');
  const n = b.readUInt16LE(f + 10), m = new Map(); let p = b.readUInt32LE(f + 16), total = 0; if (n > maxItens) ruim('o arquivo tem partes demais');
  for (let i = 0; i < n; i++) {
    if (p + 46 > b.length || b.readUInt32LE(p) !== 0x02014b50) ruim('o arquivo está danificado');
    const sinais = b.readUInt16LE(p + 8), metodo = b.readUInt16LE(p + 10), soma = b.readUInt32LE(p + 16), z = b.readUInt32LE(p + 20), tamanho = b.readUInt32LE(p + 24), tn = b.readUInt16LE(p + 28), l = b.readUInt32LE(p + 42), nome = b.toString('utf8', p + 46, p + 46 + tn);
    p += 46 + tn + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32); if (nome.endsWith('/')) continue;
    if (sinais & 1) ruim('o arquivo tem senha'); if (![0, 8].includes(metodo)) ruim('a compressão do arquivo não é aceita'); if (/(^|\/)\.\.(\/|$)|^\/|\\|\0/.test(nome) || m.has(nome)) ruim('o arquivo tem nome de parte inválido');
    if (tamanho > maxItem || (total += tamanho) > maxTotal) ruim('o conteúdo do arquivo é grande demais'); if (l + 30 > b.length || b.readUInt32LE(l) !== 0x04034b50) ruim('o arquivo está danificado');
    const ini = l + 30 + b.readUInt16LE(l + 26) + b.readUInt16LE(l + 28), bruto = b.subarray(ini, ini + z); let d; if (bruto.length !== z) ruim('o arquivo está danificado');
    try { d = metodo ? inflateRawSync(bruto, { maxOutputLength: tamanho + 1 }) : bruto; } catch { ruim('o arquivo está danificado'); } if (d.length !== tamanho || crc(d) !== soma) ruim('o arquivo está danificado');
    m.set(nome, { bruto, metodo, crc: soma, tamanho, dados: d });
  }
  return m;
}
