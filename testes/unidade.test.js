import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { arvoreLogica, avaliar } from '../motor/comum/condicoes.js';
import { aplicarEventos } from '../motor/comum/eventos.js';
import { analisar, calcular } from '../motor/formula.js';
import { validarFluxo } from '../motor/fluxo.js';
import { interpretar, mapear } from '../motor/feeds.js';
import { csv, xlsx } from '../motor/planilha.js';
import { codigoTotp } from '../servidor/acesso.js';
import { APLICACOES } from '../conteudo/aplicacoes.js';
import { Plataforma } from '../motor/plataforma.js';
import { RELATORIOS, PAINEIS, ESPACOS, FEEDS } from '../conteudo/paineis.js';
import { PAPEIS, GRUPOS } from '../conteudo/papeis.js';

const conta = (f, v = {}, ref = {}) => calcular(analisar(f), { agora: Date.parse('2027-01-10T12:00:00Z'), campo: n => v[n] ?? null, referencia: (a, b) => ref[`${a}.${b}`] || [], pesos: n => v[`peso:${n}`] ?? null });
test('lógica avançada respeita parênteses e precedência', () => {
  const r = (l, ...v) => avaliar({ condicoes: v.map((_, i) => ({ campo: String(i), op: 'igual', valor: 's' })), logica: l }, k => (v[k] ? 's' : 'n'));
  assert.equal(r('1 OU 2 E 3', 1, 0, 0), true); assert.equal(r('(1 OU 2) E 3', 1, 0, 0), false); assert.equal(r('NÃO 1 E 2', 0, 1), true); assert.equal(r('', 1, 1, 0), false);
  for (const l of ['1 E', '(1', '4', '1 2', '1; DROP TABLE', '0']) assert.throws(() => arvoreLogica(l, 3), /Lógica inválida/);
});
test('fórmulas calculam e não executam código', () => {
  assert.equal(conta('IF([a]>=6,"Crítica",IF([a]>=4,"Alta","Baixa"))', { a: 4 }), 'Alta'); assert.equal(conta('COUNTIF(REF([T],[S]),"Aberta") + 1', {}, { 'T.S': ['Aberta', 'Fechada', 'Aberta'] }), 3); assert.equal(conta('2+3*4-10/5'), 12); assert.equal(conta('MAX(REF([X],[Y]),0)'), 0);
  assert.equal(new Date(conta('DATEADD(HOUR,4,NOW())')).toISOString(), '2027-01-10T16:00:00.000Z');
  for (const f of ['constructor("x")()', 'process.exit()', '[a', 'IF(1', '1/0', 'a=>1', '__proto__(1)']) assert.throws(() => conta(f), Error, f);
});
test('regras escondem, exigem e só agem quando passam a valer', () => {
  const app = { eventos: [{ id: 'x', nome: 'x', ordem: 1, regra: { condicoes: [{ campo: 'a', op: 'igual', valor: ['s'] }] }, acoes: [{ tipo: 'layout', mostrar: ['b'], obrigatorio: ['b'] }, { tipo: 'data', campo: 'd', valor: '+4h' }] }], layout: { abas: [] } }, ctx = { agora: 0 };
  assert.ok(aplicarEventos(app, { a: ['n'] }, { ctx }).ocultos.has('b')); const r = aplicarEventos(app, { a: ['s'] }, { ctx }); assert.ok(!r.ocultos.has('b') && r.obrigatorios.has('b')); assert.equal(r.mudancas.d, '1970-01-01T04:00:00.000Z');
  assert.deepEqual(aplicarEventos(app, { a: ['s'] }, { ctx, anterior: { a: ['s'] } }).mudancas, {});
});
test('conteúdo de fábrica é coerente', () => {
  const p = new Plataforma({}), apps = structuredClone(APLICACOES), m = new Map(apps.map(a => [a.id, a])); for (const a of apps) assert.deepEqual(p.validarApp(a, m), [], a.nome); for (const a of apps) if (a.fluxo) assert.deepEqual(validarFluxo(a.fluxo), []);
  for (const a of apps) p.montar(a); const gs = new Set(GRUPOS.map(g => g.id)), rs = new Set(RELATORIOS.map(r => r.id)), ps = new Set(PAINEIS.map(x => x.id));
  for (const r of RELATORIOS) for (const k of [...(r.colunas || []), ...r.filtros.map(f => f.campo), ...(r.agrupar || []).map(g => g.campo), ...(r.ordem || []).map(o => o.campo)]) assert.ok(p.campoDe(p.app(r.app), k), `${r.id}: ${k}`);
  for (const x of PAINEIS) { x.grupos.forEach(g => assert.ok(gs.has(g))); for (const w of x.widgets) if (w.tipo === 'relatorio') assert.ok(rs.has(w.relatorio), w.relatorio); } for (const e of ESPACOS) for (const x of e.paineis) assert.ok(ps.has(x));
  for (const x of PAPEIS) { x.grupos.forEach(g => assert.ok(gs.has(g))); Object.keys(x.acessos).forEach(a => assert.ok(m.has(a), a)); } for (const f of FEEDS) for (const k of f.mapa instanceof Array ? f.mapa : []) assert.ok(p.app(f.alvo).por.has(k.para), k.para);
});
test('workflow inválido é recusado', () => { assert.ok(validarFluxo({ nos: [{ id: 'a', tipo: 'inicio', nome: 'a' }, { id: 'b', tipo: 'acao', nome: 'b' }], transicoes: [{ id: 't', de: 'a', para: 'z' }] }).length >= 3); });
test('leitores de feed', () => {
  assert.deepEqual(interpretar('nome;obs\r\n"a;1";"diz ""oi"""\r\n', 'csv'), [{ nome: 'a;1', obs: 'diz "oi"' }]); assert.equal(interpretar('{"x":[{"a":1},{"a":2}]}', 'json', 'x').length, 2); assert.equal(interpretar('{"a":1}\n{"a":2}', 'ndjson').length, 2);
  assert.equal(interpretar('<rss><channel><item><title>A &amp; B</title><link>http://x</link></item></channel></rss>', 'rss')[0].titulo, 'A & B'); assert.throws(() => interpretar('{', 'json'));
  assert.equal(mapear([{ de: 'n', para: 's', faixas: [[10, 'alta'], [0, 'baixa']] }], { n: 11 }).s, 'alta'); assert.equal(({}).poluido, undefined);
});
test('planilhas não executam fórmula e o XLSX é um ZIP válido', () => {
  const r = { tipo: 'lista', colunas: [{ nome: 'Título', tipo: 'texto' }, { nome: 'N', tipo: 'numero' }], linhas: [{ codigo: 'X-1', celulas: [{ t: '=HYPERLINK("http://mau")' }, { t: '-1,5', v: -1.5 }] }, { codigo: 'X-2', celulas: [{ t: '<a>&"' }, { t: '', v: null }] }] }, c = csv(r);
  assert.match(c, /"'=HYPERLINK/); assert.match(c, /;-1,5\r\n/); const z = xlsx(r), i = z.indexOf('xl/worksheets/sheet1.xml'), n = z.readUInt16LE(i - 4), t = z.readUInt32LE(i - 12), x = inflateRawSync(z.subarray(i + n, i + n + t)).toString(); assert.match(x, /&lt;a&gt;&amp;&quot;/); assert.ok(!x.includes('<f>')); assert.match(x, /<v>-1\.5<\/v>/);
});
test('TOTP confere com os vetores da RFC 6238', () => { const s = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; for (const [t, c] of [[59, '287082'], [1111111109, '081804'], [1234567890, '005924'], [2000000000, '279037']]) assert.equal(codigoTotp(s, Math.floor(t / 30)), c); });
