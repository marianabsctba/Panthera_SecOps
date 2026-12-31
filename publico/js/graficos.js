/* Gráficos em SVG e HTML, com dica ao passar o mouse e clique que abre a busca filtrada. */
import { h, num, quando, s, selo } from './base.js';
const SERIES = ['#e0489f', '#3987e5', '#c98500', '#199e70', '#9085e9', '#d95926'], ESTADO = { ruim: '#e5534b', serio: '#e8833a', atencao: '#e3b22f', info: '#4c93d6', bom: '#36a873', neutro: '#75757f' }, OUTRAS = '#5c5c66';
export const corDe = (x, i, todos) => (todos.some(k => k.cor) ? ESTADO[x.cor] || OUTRAS : x.id === '' && todos.length > 1 ? OUTRAS : SERIES[i] || OUTRAS);
const dica = document.getElementById('dica');
const mostra = (e, t) => { dica.textContent = t; dica.hidden = false; const x = Math.min(Math.max(e.clientX, 120), innerWidth - 120); dica.style.left = `${x}px`; dica.style.top = `${Math.max(e.clientY, 60)}px`; }, some = () => { dica.hidden = true; };
const passa = t => ({ onmousemove: e => mostra(e, t), onmouseleave: some });
addEventListener('hashchange', some);
const rotuloEixo = (n, parte) => (/^\d{4}-\d\d-\d\d$/.test(n) ? n.slice(8) + '/' + n.slice(5, 7) : /^\d{4}-\d\d$/.test(n) ? `${n.slice(5)}/${n.slice(0, 4)}` : n);
const nomeLongo = (k, parte) => (/^\d{4}-\d\d-\d\d$/.test(k.nome) ? `${parte === 'semana' ? 'Semana de ' : ''}${k.nome.split('-').reverse().join('/')}` : k.nome);
const legenda = (xs, cor) => h('div.legenda', xs.map((x, i) => h('span', h('i', { estilo: { background: cor(x, i) } }), x.nome)));
/* Junta o que passa de seis séries sem cor própria, porque uma cor repetida confunde. */
function dobrar(ss) { if (ss.length <= 6 || ss.some(x => x.cor)) return ss; const r = ss.slice(0, 5), o = ss.slice(5); return [...r, { id: '__', nome: 'Outras', valores: r[0].valores.map((_, i) => o.reduce((a, x) => a + (x.valores[i] || 0), 0)) }]; }
const teto = m => { if (m <= 0) return 1; const p = 10 ** Math.floor(Math.log10(m)); return [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x >= m); };

function vertical(r, o, linha) {
  const L = 720, A = 230, E0 = 40, B = 24, ks = r.categorias, ss = dobrar(r.series), un = { unidade: o.unidade }, cor = (x, i) => corDe(x, i, ss), una = ss.length === 1;
  const topo = teto(Math.max(...ks.map((_, i) => (linha ? Math.max(...ss.map(x => x.valores[i] || 0)) : ss.reduce((a, x) => a + (x.valores[i] || 0), 0))), 0)), y = v => 8 + (A - B - 8) * (1 - v / topo), pas = (L - E0) / ks.length, x0 = i => E0 + i * pas, lb = Math.min(26, Math.max(2, pas - 2)), cada = Math.ceil(ks.length / 9);
  const svg = s('svg', { viewBox: `0 0 ${L} ${A}`, role: 'img', 'aria-label': `${o.nome || 'Gráfico'}: ${ks.length} pontos` });
  if (una) svg.append(s('defs', {}, s('linearGradient', { id: 'metal-v' }, [['0', '#8a1560'], ['.4', '#ffc4e8'], ['.62', '#ff5fbd'], ['1', '#8a1560']].map(([a, c]) => s('stop', { offset: a, 'stop-color': c })))));
  for (const f of [0, .5, 1]) { svg.append(s('line', { x1: E0, x2: L, y1: y(topo * f), y2: y(topo * f), class: f ? 'grade-eixo' : 'base' })); const t = s('text', { x: E0 - 8, y: y(topo * f) + 4, 'text-anchor': 'end' }); t.textContent = num(topo * f, { casas: topo < 5 ? 1 : 0 }); svg.append(t); }
  if (linha) ss.forEach((x, j) => { let d = '', solto = true; x.valores.forEach((v, i) => { if (v === null) { solto = true; return; } d += `${solto ? 'M' : 'L'}${x0(i) + pas / 2} ${y(v)}`; solto = false; }); svg.append(s('path', { d, fill: 'none', stroke: cor(x, j), 'stroke-width': 2, 'stroke-linejoin': 'round' }), ...x.valores.map((v, i) => v !== null && ks.length < 40 && s('circle', { cx: x0(i) + pas / 2, cy: y(v), r: 4, fill: cor(x, j), stroke: '#1a1a1e', 'stroke-width': 2 })).filter(Boolean)); });
  ks.forEach((k, i) => {
    if (!linha) { let ac = 0; ss.forEach((x, j) => { const v = x.valores[i] || 0; if (!v) return; const a = y(ac), b = y(ac += v), al = Math.max(1, a - b - (una ? 0 : 1.5)); svg.append(s('rect', { x: x0(i) + (pas - lb) / 2, y: b, width: lb, height: al, rx: Math.min(2, lb / 2), fill: una ? 'url(#metal-v)' : cor(x, j) })); }); }
    if (i % cada === 0) { const t = s('text', { x: x0(i) + pas / 2, y: A - 6, 'text-anchor': 'middle' }); t.textContent = rotuloEixo(k.nome).slice(0, 14); svg.append(t); }
    const tx = `${nomeLongo(k, r.eixo.parte)}\n${ss.filter(x => una || x.valores[i]).map(x => `${una ? '' : `${x.nome}: `}${x.valores[i] === null ? 'sem dado' : num(x.valores[i], un)}`).join('\n') || 'nenhum'}`;
    svg.append(s('rect', { x: x0(i), y: 0, width: pas, height: A - B, class: 'faixa-toque', 'data-alvo': o.abrir ? '1' : null, onclick: o.abrir && (() => o.abrir(k)), ...passa(tx) }));
  });
  return h('div.grafico', svg, !una && legenda(ss, cor));
}
function horizontal(r, o) {
  const ss = dobrar(r.series), una = ss.length === 1, cor = (x, i) => corDe(x, i, ss), tot = r.categorias.map((_, i) => ss.reduce((a, x) => a + (x.valores[i] || 0), 0)), m = Math.max(...tot, 1), ks = r.categorias.map((k, i) => ({ ...k, i })), max = o.max || 10, un = { unidade: o.unidade };
  if (!r.categorias.some(k => k.cor)) ks.sort((a, b) => tot[b.i] - tot[a.i]);
  return h('div', ks.slice(0, max).map(k => h('button.barra-linha', { type: 'button', onclick: () => o.abrir?.(k), ...passa(`${k.nome}\n${ss.filter(x => una || x.valores[k.i]).map(x => `${una ? '' : `${x.nome}: `}${num(x.valores[k.i], un)}`).join('\n')}`) }, h('span', k.nome), h('span.numero', num(tot[k.i], un)), h('span.barra-trilho', ss.map((x, j) => (x.valores[k.i] ? h('i', { classe: una && !k.cor ? 'metalico' : '', estilo: { width: `${x.valores[k.i] / m * 100}%`, ...(una ? (k.cor ? { background: ESTADO[k.cor] } : {}) : { background: cor(x, j) }) } }) : null))))), ks.length > max && h('p.fraco', `e mais ${ks.length - max}`), !una && legenda(ss, cor));
}
function rosca(r, o) {
  const ks = r.categorias.map((k, i) => ({ ...k, v: r.series[0].valores[i] || 0 })).filter(k => k.v), t = ks.reduce((a, k) => a + k.v, 0), C = 2 * Math.PI * 52; let ac = 0;
  const svg = s('svg', { viewBox: '0 0 140 140', role: 'img', 'aria-label': o.nome || 'Rosca' }, ks.map((k, i) => { const f = k.v / t, el = s('circle', { cx: 70, cy: 70, r: 52, fill: 'none', stroke: corDe(k, i, ks), 'stroke-width': 18, 'stroke-dasharray': `${Math.max(1, f * C - (ks.length > 1 ? 2 : 0))} ${C}`, 'stroke-dashoffset': -ac * C, transform: 'rotate(-90 70 70)', 'data-alvo': 1, onclick: () => o.abrir?.(k), ...passa(`${k.nome}\n${num(k.v)} (${num(f * 100, { casas: 0 })}%)`) }); ac += f; return el; }));
  const tx = s('text', { x: 70, y: 77, 'text-anchor': 'middle' }); tx.textContent = num(t); tx.setAttribute('class', 'total'); svg.append(tx);
  return h('div.rosca.grafico', svg, h('div.legenda', ks.map((k, i) => h('span', h('i', { estilo: { background: corDe(k, i, ks) } }), k.nome, h('b.numero', num(k.v))))));
}
function calor(r) {
  const m = Math.max(...r.series.flatMap(x => x.valores), 1);
  return h('div.rola', h('table.calor', h('thead', h('tr', h('th', r.eixo.nome), r.series.map(x => h('th', x.nome)))), h('tbody', r.categorias.map((k, i) => h('tr', h('th', k.nome), r.series.map(x => { const v = x.valores[i] || 0; return h('td.numero', { estilo: { background: v ? `color-mix(in oklab, #e0489f ${Math.round(18 + v / m * 72)}%, #1a1a1e)` : 'var(--d7)', color: v ? '#fff' : 'var(--t2)' } }, v || '·'); }))))));
}
export function tabelaDe(r, o = {}) { return h('div.rola', h('table', h('thead', h('tr', h('th', r.eixo.nome), r.series.map(x => h('th.direita', x.nome)))), h('tbody', r.categorias.map((k, i) => h('tr', h('td', nomeLongo(k, r.eixo.parte)), r.series.map(x => h('td.direita.numero', num(x.valores[i], { unidade: o.unidade })))))))); }
export function calendario(r, campo) {
  const dias = new Map(), i = r.colunas.findIndex(c => c.id === campo); let mes = new Date(); mes = new Date(mes.getFullYear(), mes.getMonth(), 1);
  const ch = d => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; for (const l of r.linhas) { const v = l.celulas[i]?.v; if (v) { const k = ch(new Date(v)); (dias.get(k) || dias.set(k, []).get(k)).push(l); } }
  const el = h('div'); const pinta = () => { const n = new Date(mes.getFullYear(), mes.getMonth() + 1, 0).getDate(), hoje = ch(new Date()); el.replaceChildren(h('div.cabecalho', h('h3', mes.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })), h('div.acoes', [-1, 1].map(d => h('button.botao.mini', { type: 'button', 'aria-label': d < 0 ? 'Mês anterior' : 'Próximo mês', onclick: () => { mes = new Date(mes.getFullYear(), mes.getMonth() + d, 1); pinta(); } }, d < 0 ? '‹' : '›')))), h('div.calendario', ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'].map(x => h('b', x)), Array.from({ length: mes.getDay() }, () => h('span')), Array.from({ length: n }, (_, k) => { const d = new Date(mes.getFullYear(), mes.getMonth(), k + 1), ls = dias.get(ch(d)) || []; return h('div', { classe: ch(d) === hoje ? 'hoje' : '' }, k + 1, ls.slice(0, 3).map(l => h('a', { href: `#/registro/${l.id}`, title: l.celulas[0].t }, l.celulas[0].t || l.codigo)), ls.length > 3 && h('span.fraco', `+${ls.length - 3}`)); }))); }; pinta(); return el;
}
export const EXIBICOES = { tabela: 'Tabela', numero: 'Número', colunas: 'Colunas', empilhadas: 'Colunas empilhadas', barras: 'Barras', barrasEmpilhadas: 'Barras empilhadas', linhas: 'Linhas', rosca: 'Rosca', calor: 'Mapa de calor', calendario: 'Calendário' };
export function grafico(r, o) {
  if (!r.categorias.length) return h('p.vazio', 'Nenhum registro neste recorte');
  switch (o.exibicao) { case 'barras': case 'barrasEmpilhadas': return horizontal(r, o); case 'linhas': return vertical(r, o, true); case 'rosca': return r.categorias.length > 6 && !r.categorias.some(k => k.cor) ? horizontal(r, o) : rosca(r, o); case 'calor': return calor(r); case 'tabela': return tabelaDe(r, o); default: return vertical(r, o, false); }
}
