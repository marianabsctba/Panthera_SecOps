import test from 'node:test';
import assert from 'node:assert/strict';
import { agrupar, base, distribuir, escolher, faixas, limpar } from '../publico/js/mapas/areas.js';
import { BRASIL, MUNDO } from '../publico/js/mapas/projecao.js';
const acha = async (b, t) => (await base(b)).m.get(limpar(t))?.id, cat = l => l.map(([nome]) => ({ id: nome, nome }));

test('mapa: reconhece o país por sigla, português, inglês e nome antigo', async () => {
  for (const [t, id] of [['Brasil', 'BR'], ['brazil', 'BR'], ['BRA', 'BR'], ['Países Baixos', 'NL'], ['The Netherlands', 'NL'], ['Holanda', 'NL'], ['EUA', 'US'], ['United States', 'US'], ['Rússia', 'RU'], ['Russian Federation', 'RU'], ['Alemanha', 'DE'], ['Coreia do Sul', 'KR'], ['South Korea', 'KR'], ['Viet Nam', 'VN'], ['Türkiye', 'TR'], ['Turkey', 'TR'], ['Côte d’Ivoire', 'CI'], ['Singapura', 'SG'], ['Singapore', 'SG'], ['Hong Kong', 'HK'], ['Iran', 'IR'], ['Irã', 'IR'], ['República Tcheca', 'CZ'], ['Reino Unido', 'GB'], ['Guiana', 'GY'], ['Guiné', 'GN'], ['Níger', 'NE'], ['Nigéria', 'NG'], ['Dominica', 'DM'], ['República Dominicana', 'DO']]) assert.equal(await acha('mundo', t), id, t);
  assert.equal(await acha('mundo', 'Atlântida'), undefined); const { l } = await base('mundo'); assert.equal(new Set(l.map(x => x.id)).size, l.length); assert.ok(l.length > 230);
});
test('mapa: estados por sigla e nome; escolhe o mapa certo sozinho', async () => {
  assert.equal((await base('brasil')).l.length, 27); assert.equal(await acha('brasil', 'pr'), 'PR'); assert.equal(await acha('brasil', 'Sao Paulo'), 'SP');
  assert.equal(await escolher(['SP', 'PR', 'SC']), 'brasil'); assert.equal(await escolher(['PA', 'MT']), 'brasil'); assert.equal(await escolher(['BR', 'US', 'PA']), 'mundo'); assert.equal(await escolher(['SP'], 'mundo'), 'mundo'); assert.equal(await escolher([]), 'mundo');
});
test('mapa: junta nomes da mesma área, não soma média e diz o que ficou de fora', async () => {
  const { m } = await base('mundo'), ks = [...cat([['Brasil'], ['BR'], ['China'], ['Marte']]), { id: '', nome: '(vazio)' }], a = distribuir(ks, [3, 2, 4, 7, 1], m, true); assert.deepEqual(a.areas.map(x => [x.a.id, x.v, x.ks.length]), [['BR', 5, 2], ['CN', 4, 1]]); assert.deepEqual(a.fora.map(x => [x.nome, x.v]), [['Marte', 7], ['(vazio)', 1]]);
  assert.equal(distribuir(ks, [3, 2, null, null, null], m, false).areas[0].v, 3); assert.deepEqual(faixas([5]), [[5, 5]]); assert.deepEqual(faixas([1, 1, 2]), [[1, 1], [2, 2]]); const f = faixas([1, 2, 3, 4, 5, 6, 7, 8, 9, 100]); assert.equal(f.length, 5); assert.deepEqual([f[0][0], f[4][1]], [1, 100]); assert.deepEqual(faixas([]), []);
});
/* Confere a posição contra o desenho: o ponto precisa cair dentro da área certa. */
function dentro(d, [x, y]) { let r = false; for (const p of d.split('M').slice(1)) { const n = p.replace('z', '').split('l').map(t => t.match(/-?\d+/g).map(Number)), l = [[n[0][0], n[0][1]]]; for (let i = 0; i < n[1].length; i += 2) l.push([l.at(-1)[0] + n[1][i], l.at(-1)[1] + n[1][i + 1]]); for (let i = 0, j = l.length - 1; i < l.length; j = i++) if ((l[i][1] > y) !== (l[j][1] > y) && x < (l[j][0] - l[i][0]) * (y - l[i][1]) / (l[j][1] - l[i][1]) + l[i][0]) r = !r; } return r; }
test('mapa: a cidade cai no estado e no país certos', async () => {
  const ond = async (b, proj, lon, lat) => (await base(b)).l.filter(x => dentro(x.d, proj.posicao(lon, lat))).map(x => x.id).join();
  for (const [uf, lat, lon] of [['PR', -25.43, -49.27], ['SP', -22.91, -47.06], ['SC', -26.3, -48.95], ['DF', -15.79, -47.88], ['AM', -3.1, -60.1], ['RR', 2.82, -60.67], ['RS', -30, -51.3], ['AC', -9.97, -67.8], ['PB', -7.1, -36.8]]) { assert.equal(await ond('brasil', BRASIL, lon, lat), uf); assert.equal(await ond('mundo', MUNDO, lon, lat), 'BR'); }
  for (const [id, lat, lon] of [['FR', 48.85, 2.35], ['DE', 52.5, 13.4], ['RU', 55.75, 37.6], ['CN', 39.9, 116.4], ['AU', -33.8, 150.9], ['US', 39, -98], ['ZA', -26.2, 28], ['LS', -29.6, 28.2]]) assert.equal(await ond('mundo', MUNDO, lon, lat), id, id);
  assert.deepEqual(agrupar([{ x: 0, y: 0, l: 1 }, { x: 3, y: 4, l: 2 }, { x: 90, y: 0, l: 3 }], 6).map(g => g.ls), [[1, 2], [3]]);
});
