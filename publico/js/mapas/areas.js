/* Contas dos mapas, sem tela: reconhece nomes de países e estados, soma e separa em faixas. */
import { BRASIL, MUNDO } from './projecao.js';
export const TONS = ['#5e1745', '#8a2566', '#b9388a', '#e65fb0', '#ffb3df'], VAZIO = '#2b2b31';
export const BASES = { mundo: { ...MUNDO, nome: 'países' }, brasil: { ...BRASIL, nome: 'estados' } };
const cache = {};
export const limpar = t => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/^the /, '');
const APELIDOS = { US: ['EUA', 'Estados Unidos da América', 'United States of America'], NL: ['Holanda'], GB: ['Inglaterra', 'UK', 'Great Britain', 'England', 'Escócia', 'Scotland'], RU: ['Federação Russa'], IR: ['Iran, Islamic Republic of'], KR: ['Korea, Republic of', 'Korea', 'Coreia'], KP: ['Korea, Democratic People\'s Republic of'], VN: ['Viet Nam', 'Vietnã'], CZ: ['República Tcheca', 'Czech Republic'], TR: ['Turkey', 'Turquia'], CI: ['Ivory Coast'], MM: ['Burma'], TW: ['Taiwan, Province of China'], MD: ['Moldova, Republic of'], VE: ['Venezuela, Bolivarian Republic of'], BO: ['Bolivia, Plurinational State of'], TZ: ['Tanzania, United Republic of'], SY: ['Syrian Arab Republic'], LA: ['Lao People\'s Democratic Republic'], CD: ['Congo, The Democratic Republic of the', 'Zaire'], AE: ['UAE'], HK: ['Hong Kong'], MO: ['Macau'] };
/* Lista de áreas e índice de nomes: sigla, português, inglês e espanhol. */
export async function base(nome) {
  return cache[nome] ||= import(`./${nome}.js`).then(({ default: l }) => {
    const m = new Map(), poe = (t, x) => { const k = limpar(t); if (k && !m.has(k)) m.set(k, x); }; for (const x of l) for (const t of [x.id, x.nome]) poe(t, x); for (const x of l) for (const t of x.outros) poe(t, x);
    if (nome === 'mundo') for (const x of l) { for (const t of APELIDOS[x.id] || []) poe(t, x); for (const lg of ['pt-BR', 'pt-PT', 'en', 'es']) try { poe(new Intl.DisplayNames(lg, { type: 'region' }).of(x.id), x); } catch { /* idioma ausente no navegador */ } }
    return { l, m };
  }).catch(e => { delete cache[nome]; throw e; });
}
/* Sem escolha, usa o mapa que reconhece mais nomes. */
export async function escolher(nomes, fixo) {
  if (BASES[fixo]) return fixo; const [b, m] = await Promise.all([base('brasil'), base('mundo')]), n = x => nomes.filter(k => x.m.has(limpar(k))).length; return n(b) && n(b) >= n(m) ? 'brasil' : 'mundo';
}
/* Junta nomes diferentes da mesma área. Média e mínimo não somam: vale o maior, e a dica mostra cada um. */
export function distribuir(cats, valores, m, soma) {
  const areas = new Map(), fora = []; cats.forEach((k, i) => { const v = valores[i], a = k.id !== '' && m.get(limpar(k.nome)); if (v === null || v === undefined) return; if (!a) { if (v) fora.push({ ...k, v }); return; } const x = areas.get(a.id) || { a, v: null, ks: [] }; x.ks.push({ ...k, v }); x.v = x.v === null ? v : soma ? x.v + v : Math.max(x.v, v); areas.set(a.id, x); }); return { areas: [...areas.values()], fora };
}
/* Até cinco faixas com quantidade parecida de áreas em cada uma. */
export function faixas(vs) { const u = [...new Set(vs)].sort((a, b) => a - b), n = Math.min(TONS.length, u.length); return Array.from({ length: n }, (_, i) => { const p = u.slice(Math.round(i * u.length / n), Math.round((i + 1) * u.length / n)); return [p[0], p.at(-1)]; }); }
export function agrupar(ps, dist) { const g = []; for (const p of ps) { const x = g.find(k => Math.hypot(k.x - p.x, k.y - p.y) < dist); if (x) x.ls.push(p.l); else g.push({ x: p.x, y: p.y, ls: [p.l] }); } return g; }
