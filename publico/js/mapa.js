/* Mapas em SVG, desenhados aqui, sem serviço de fora: áreas pintadas pela quantidade e pontos por latitude e longitude. */
import { elo, h, num, s } from './base.js';
import { passa, some } from './dica.js';
import { agrupar, base, BASES, distribuir, escolher, faixas, limpar, TONS, VAZIO } from './mapas/areas.js';
import { BRASIL } from './mapas/projecao.js';

/* Quadro com zoom por botão e arraste. A primeira aproximação vai para onde estão os dados. */
function quadro(b, rotulo, foco, mudou) {
  const svg = s('svg', { viewBox: `0 0 ${b.largura} ${b.altura}`, role: 'group', 'aria-label': rotulo, class: 'mapa' }), v = { k: 1, x: b.largura / 2, y: b.altura / 2 }; let ini = null, andou = false;
  const aplica = () => { const l = b.largura / v.k, a = b.altura / v.k; v.x = Math.min(Math.max(v.x, l / 2), b.largura - l / 2); v.y = Math.min(Math.max(v.y, a / 2), b.altura - a / 2); svg.setAttribute('viewBox', `${v.x - l / 2} ${v.y - a / 2} ${l} ${a}`); svg.classList.toggle('perto', v.k > 1); }, zoom = f => { if (v.k === 1 && f > 1 && foco.length) for (const [k, i] of [['x', 0], ['y', 1]]) v[k] = foco.reduce((s, p) => s + p[i], 0) / foco.length; v.k = Math.min(Math.max(v.k * f, 1), 24); aplica(); mudou?.(); };
  const px = () => Math.max(b.largura / (svg.clientWidth || 700), b.altura / (svg.clientHeight || 700)) / v.k;
  svg.addEventListener('pointerdown', e => { andou = false; if (v.k > 1) ini = { x: e.clientX, y: e.clientY, vx: v.x, vy: v.y, id: e.pointerId }; });
  svg.addEventListener('pointermove', e => { if (!ini || ini.id !== e.pointerId) return; const dx = e.clientX - ini.x, dy = e.clientY - ini.y; if (!andou && Math.hypot(dx, dy) < 5) return; if (!andou) { andou = true; svg.setPointerCapture(e.pointerId); some(); } v.x = ini.vx - dx * px(); v.y = ini.vy - dy * px(); aplica(); });
  for (const t of ['pointerup', 'pointercancel']) svg.addEventListener(t, () => { ini = null; }); svg.addEventListener('click', e => { if (andou) { e.stopPropagation(); andou = false; } }, true);
  const bt = (t, n, fn) => h('button.botao.mini', { type: 'button', 'aria-label': n, title: n, onclick: fn }, t);
  return { svg, v, px, aplica, el: h('div.mapa-quadro', svg, h('div.mapa-zoom', bt('+', 'Aproximar', () => zoom(1.7)), bt('−', 'Afastar', () => zoom(1 / 1.7)), bt('⟲', 'Ver tudo', () => { v.k = 1; aplica(); mudou?.(); }))) };
}
const agir = fn => (fn ? { tabindex: 0, 'data-alvo': 1, role: 'button', onclick: fn, onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } } } : {});
const espera = fn => { const el = h('div.grafico', h('p.fraco', 'Carregando o mapa…')); fn().then(x => el.replaceChildren(...x.filter(Boolean)), () => el.replaceChildren(h('p.erro', 'O mapa não carregou. Atualize a página.'))); return el; };

export const mapaDeAreas = (r, o) => espera(async () => {
  const nome = await escolher(r.categorias.map(k => k.nome), o.base), b = BASES[nome], { l, m } = await base(nome), op = o.estatistica?.op || 'contar', un = { unidade: o.unidade }, { areas, fora } = distribuir(r.categorias, r.series[0].valores, m, ['contar', 'soma'].includes(op));
  const fs = faixas(areas.map(x => x.v)), tom = v => TONS[Math.round((fs.findIndex(f => v <= f[1])) * (TONS.length - 1) / Math.max(1, fs.length - 1))] || TONS.at(-1), por = new Map(areas.map(x => [x.a.id, x])), q = quadro(b, `${o.nome || 'Mapa'}: ${areas.length} ${b.nome} com registros`, areas.map(x => x.a.c));
  const jeito = (a, x) => { const outros = x && (x.ks.length > 1 || limpar(x.ks[0].nome) !== limpar(a.nome)) ? `\n${x.ks.map(k => `${k.nome}: ${num(k.v, un)}`).join('\n')}` : '', t = `${a.nome}\n${x ? num(x.v, un) : 'nenhum'}${outros}`; return { ...passa(t), ...(x ? { 'aria-label': t.replaceAll('\n', ', '), ...agir(o.abrir && (() => o.abrir({ ids: x.ks.map(k => k.id) }))) } : {}) }; };
  q.svg.append(...l.map(a => { const x = por.get(a.id); return s('path', { d: a.d, fill: x ? tom(x.v) : VAZIO, ...jeito(a, x) }); }), ...areas.filter(x => x.a.a < b.largura * b.altura / 150000).map(x => s('circle', { cx: x.a.c[0], cy: x.a.c[1], r: b.largura / 140, fill: tom(x.v), class: 'ponto', ...jeito(x.a, x) })));
  return [q.el, areas.length > 0 && h('div.legenda', fs.map((f, i) => h('span', h('i', { estilo: { background: tom(f[0]) } }), f[0] === f[1] ? num(f[0], un) : `${num(f[0], un)} a ${num(f[1], un)}`)), h('span', h('i', { estilo: { background: VAZIO } }), 'nenhum')),
    fora.length > 0 && h('p.fraco', `Fora do mapa: ${fora.slice(0, 6).map(k => `${k.nome} (${num(k.v, un)})`).join(', ')}${fora.length > 6 ? ` e mais ${fora.length - 6}` : ''}`)];
});
export const mapaDePontos = (r, o) => espera(async () => {
  const col = k => r.colunas.findIndex(c => c.id === k), iLat = col(o.pontos?.lat), iLon = col(o.pontos?.lon), iT = r.colunas.findIndex((c, i) => i !== iLat && i !== iLon); if (iLat < 0 || iLon < 0) return [h('p.vazio', 'Escolha os campos de latitude e longitude em Filtros e gráficos')];
  const n = x => (typeof x?.v === 'number' ? x.v : null), cs = r.linhas.map(l => ({ l, lat: n(l.celulas[iLat]), lon: n(l.celulas[iLon]) })), bons = cs.filter(p => p.lat !== null && p.lon !== null && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180), nome = BASES[o.base] ? o.base : bons.length && bons.every(p => BRASIL.dentro(p.lon, p.lat)) ? 'brasil' : 'mundo';
  const b = BASES[nome], { l } = await base(nome), ps = bons.map(p => { const [x, y] = b.posicao(p.lon, p.lat); return { ...p, x, y }; }).filter(p => p.x >= 0 && p.x <= b.largura && p.y >= 0 && p.y <= b.altura), texto = x => (iT >= 0 && x.celulas[iT].t) || x.codigo, cam = s('g', {}), lista = h('div'), q = quadro(b, `${o.nome || 'Mapa'}: ${ps.length} pontos`, ps.map(p => [p.x, p.y]), () => pinta());
  const pinta = () => { some(); const u = q.px(); cam.replaceChildren(...agrupar(ps, 16 * u).map(g => { const c = g.ls.length, raio = (c > 1 ? Math.min(20, 9 + Math.log2(c) * 2) : 7) * u, ver = () => { if (c === 1) { location.hash = `#/registro/${g.ls[0].id}`; return; } lista.replaceChildren(h('div.mapa-lista', h('strong', `${num(c)} registros neste ponto`), h('ul', g.ls.slice(0, 50).map(x => h('li', elo(`${x.codigo} ${texto(x)}`, `#/registro/${x.id}`)))), c > 50 && h('p.fraco', `e mais ${num(c - 50)}`))); }; const t = c === 1 ? `${g.ls[0].codigo}\n${texto(g.ls[0])}` : `${num(c)} registros\n${g.ls.slice(0, 5).map(texto).join('\n')}${c > 5 ? '\n…' : ''}`, el = s('g', { class: 'ponto', 'aria-label': t.replaceAll('\n', ', '), ...passa(t), ...agir(ver) }, [s('circle', { cx: g.x, cy: g.y, r: raio, fill: TONS[3] })]); if (c > 1) { const n1 = s('text', { x: g.x, y: g.y, 'text-anchor': 'middle', 'dominant-baseline': 'central' }); n1.style.fontSize = `${11 * u}px`; n1.textContent = num(c); el.append(n1); } return el; })); };
  q.svg.append(...l.map(a => s('path', { d: a.d, fill: VAZIO })), cam); requestAnimationFrame(pinta);
  const sem = cs.length - ps.length; return [q.el, lista, h('p.fraco', [`${num(ps.length)} no mapa`, sem > 0 && `${num(sem)} sem coordenada válida${nome === 'brasil' ? ' ou fora do Brasil' : ''}`, r.total > r.linhas.length && `mostrando ${num(r.linhas.length)} de ${num(r.total)}`].filter(Boolean).join(' · '))];
});
