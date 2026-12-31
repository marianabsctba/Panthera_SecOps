/* Refaz publico/js/mapas/{mundo,brasil}.js. Só precisa rodar se as fontes mudarem.
   Mundo: Natural Earth 1:10m, fronteiras no ponto de vista do Brasil, domínio público (naturalearthdata.com).
   Brasil: malha dos estados do IBGE (servicodados.ibge.gov.br).
   Uso: node implantacao/gerar-mapas.mjs paises.json estados.json, já simplificados com
   npx mapshaper origem.json -simplify 6% weighted keep-shapes -o destino.json */
import fs from 'node:fs';
import { BRASIL, MUNDO } from '../publico/js/mapas/projecao.js';
const [paises, estados] = process.argv.slice(2).map(f => JSON.parse(fs.readFileSync(f, 'utf8')).features);
const area = l => Math.abs(l.reduce((s, [x, y], i) => { const [a, b] = l[(i + 1) % l.length]; return s + x * b - a * y; }, 0) / 2);
function desenho(g, proj, minimo) {
  const partes = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map(p => p.map(l => l.map(([x, y]) => proj.posicao(x, y)).filter((q, i, t) => !i || q[0] !== t[i - 1][0] || q[1] !== t[i - 1][1]))).map(p => ({ p, a: area(p[0]) })).sort((a, b) => b.a - a.a);
  const usa = partes.filter((x, i) => !i || x.a >= minimo), [[maior]] = [usa[0].p], xs = maior.map(q => q[0]), ys = maior.map(q => q[1]);
  const d = usa.flatMap(x => x.p.filter((l, i) => l.length > 3 && (!i || area(l) >= minimo))).map(l => { l = l.slice(0, -1); return `M${l[0].join(' ')}l${l.slice(1).map((q, i) => `${q[0] - l[i][0]} ${q[1] - l[i][1]}`).join(' ')}z`; }).join('').replaceAll(' -', '-');
  return { d, c: [Math.round((Math.min(...xs) + Math.max(...xs)) / 2), Math.round((Math.min(...ys) + Math.max(...ys)) / 2)], a: Math.round(usa.reduce((s, x) => s + x.a, 0)) };
}
const grava = (arq, topo, l) => fs.writeFileSync(new URL(`../publico/js/mapas/${arq}.js`, import.meta.url), `${topo}\nexport default [\n${l.map(x => JSON.stringify(x)).join(',\n')}\n];\n`);
const pt = new Intl.DisplayNames('pt-BR', { type: 'region' });
const nomeBr = c => { try { return /^[A-Z]{2}$/.test(c) ? pt.of(c) : null; } catch { return null; } };
const unicos = new Set(), mundo = paises.filter(f => /^[A-Z]{2}$/.test(f.properties.ISO_A2_EH) && f.properties.ISO_A2_EH !== 'AQ' && f.geometry).map(({ properties: p, geometry: g }) => { const iso = p.ISO_A2_EH, nome = nomeBr(iso) || p.NAME_PT || p.NAME, outros = [...new Set([p.NAME_PT, p.NAME, p.NAME_LONG, p.ADMIN, p.FORMAL_EN, p.ISO_A3_EH].filter(x => x && x !== '-99' && x !== nome))]; return { id: iso, nome, outros, ...desenho(g, MUNDO, 12) }; }).sort((a, b) => (a.id !== b.id ? (a.id < b.id ? -1 : 1) : b.a - a.a)).filter(x => !unicos.has(x.id) && unicos.add(x.id));
grava('mundo', '/* Países. Fonte: Natural Earth, domínio público, fronteiras no ponto de vista do Brasil. Gerado por implantacao/gerar-mapas.mjs */', mundo);
const UF = { 11: 'RO Rondônia', 12: 'AC Acre', 13: 'AM Amazonas', 14: 'RR Roraima', 15: 'PA Pará', 16: 'AP Amapá', 17: 'TO Tocantins', 21: 'MA Maranhão', 22: 'PI Piauí', 23: 'CE Ceará', 24: 'RN Rio Grande do Norte', 25: 'PB Paraíba', 26: 'PE Pernambuco', 27: 'AL Alagoas', 28: 'SE Sergipe', 29: 'BA Bahia', 31: 'MG Minas Gerais', 32: 'ES Espírito Santo', 33: 'RJ Rio de Janeiro', 35: 'SP São Paulo', 41: 'PR Paraná', 42: 'SC Santa Catarina', 43: 'RS Rio Grande do Sul', 50: 'MS Mato Grosso do Sul', 51: 'MT Mato Grosso', 52: 'GO Goiás', 53: 'DF Distrito Federal' };
grava('brasil', '/* Estados. Fonte: malha territorial do IBGE. Gerado por implantacao/gerar-mapas.mjs */', estados.map(f => { const [, id, nome] = /^(..) (.+)$/.exec(UF[f.properties.codarea]); return { id, nome, outros: [], ...desenho(f.geometry, BRASIL, 40) }; }).sort((a, b) => (a.id < b.id ? -1 : 1)));
console.log(mundo.length, 'países', estados.length, 'estados');
