/* Mostra e edita o valor de cada tipo de campo. */
import { api, app, arr, botao, E, elo, escolha, fontePessoas, fonteRegistros, h, num, paraCampo, quando, selo, tamanho, vazio } from './base.js';

export function mostrar(c, v, nomes = {}) {
  if (vazio(v) && v !== 0) return h('span.fraco', '—');
  const op = x => { const o = c.opcoes?.find(k => k.id === x); return selo(o?.nome || x, o?.cor); };
  switch (c.tipo) {
    case 'lista': return h('span.selos', arr(v).map(op));
    case 'data': case 'publicado': case 'atualizado': return quando(v, c.semHora);
    case 'numero': return h('span.numero', num(v, c));
    case 'usuarios': case 'criador': case 'permissao': return arr(v).map(x => nomes[x] || E.nomes.get(x) || x).join(', ');
    case 'ref': return h('span', arr(v).map((x, i) => [i ? ', ' : '', elo(nomes[x] || 'Abrir', `#/registro/${x}`)]));
    case 'links': return h('span', arr(v).map((l, i) => [i ? h('br') : '', h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, l.nome)]));
    case 'anexo': return h('div.pilha', v.map(a => h('div', h('a', { href: `/api/anexos/${a.id}` }, a.nome), h('span.fraco', `  ${tamanho(a.tamanho)} · SHA-256 ${a.sha256.slice(0, 16)}…`))));
    case 'imagem': return h('div.imagens', v.map(a => h('a', { href: `/api/anexos/${a.id}` }, h('img', { src: `/api/anexos/${a.id}?ver`, alt: a.nome }))));
    case 'subform': { const s = E.apps.get(c.sub); return h('div.rola', h('table', h('thead', h('tr', s.campos.map(k => h('th', k.nome)))), h('tbody', v.map(l => h('tr', s.campos.map(k => h('td', mostrar(k, l[k.id], nomes)))))))); }
    case 'matriz': return h('div.rola', h('table', h('tbody', c.linhas.map(l => h('tr', h('th', l.nome), h('td', arr(v[l.id]).map(k => c.colunas.find(x => x.id === k)?.nome).join(', ') || '—'))))));
    case 'votacao': case 'cast': return h('div.selos', Object.entries(v).map(([p, o]) => h('span.selo', { classe: c.opcoes.find(k => k.id === o)?.cor || 'neutro' }, `${nomes[p] || p}: ${c.opcoes.find(k => k.id === o)?.nome || o}`)));
    default: return h('span.linhas', String(v));
  }
}
export const EDITAVEIS = ['texto', 'numero', 'data', 'lista', 'usuarios', 'ref', 'ip', 'links', 'subform', 'matriz'];
export const editavel = c => EDITAVEIS.includes(c.tipo) && !c.formula && !c.metrica && !c.travado;

export function editor(c, v, mudou, { opcoes, nomes = {}, id } = {}) {
  const ops = c.opcoes?.filter(o => !opcoes || opcoes.includes(o.id) || arr(v).includes(o.id)), base = { id, 'aria-label': c.nome };
  switch (c.tipo) {
    case 'texto': return c.longo ? h('textarea', { ...base, rows: 4, value: v ?? '', maxLength: c.max || 50000, oninput: e => mudou(e.target.value, true), onchange: e => mudou(e.target.value) }) : h('input', { ...base, type: 'text', value: v ?? '', maxLength: c.max || 50000, oninput: e => mudou(e.target.value, true), onchange: e => mudou(e.target.value) });
    case 'ip': return h('input', { ...base, type: 'text', value: v ?? '', placeholder: '192.0.2.10', onchange: e => mudou(e.target.value) });
    case 'numero': return h('input', { ...base, type: 'text', inputMode: 'decimal', value: vazio(v) ? '' : String(v).replace('.', ','), onchange: e => mudou(e.target.value === '' ? null : e.target.value) });
    case 'data': return c.semHora ? h('input', { ...base, type: 'date', value: (v || '').slice(0, 10), onchange: e => mudou(e.target.value || null) }) : h('input', { ...base, type: 'datetime-local', value: paraCampo(v), onchange: e => mudou(e.target.value ? new Date(e.target.value).toISOString() : null) });
    case 'lista': if (c.multiplo) { let sel = arr(v); return h('div.multi', { id, role: 'group', 'aria-label': c.nome }, ops.map(o => h('label.marca-op', h('input', { type: 'checkbox', checked: sel.includes(o.id), onchange: e => { sel = e.target.checked ? [...sel, o.id] : sel.filter(x => x !== o.id); mudou(sel); } }), o.nome))); } return h('select', { ...base, onchange: e => mudou(e.target.value ? [e.target.value] : null) }, h('option', { value: '' }, ''), ops.map(o => h('option', { value: o.id, selected: arr(v)[0] === o.id }, o.nome)));
    case 'usuarios': return escolha({ valores: arr(v), nomes: Object.entries(nomes), fonte: fontePessoas(c), multiplo: c.multiplo, mudou, rotulo: c.nome });
    case 'ref': return E.apps.has(c.alvo) ? escolha({ valores: arr(v), nomes: Object.entries(nomes).filter(([k]) => /^\d+$/.test(k)).map(([k, n]) => [+k, n]), fonte: async t => { const r = await fonteRegistros(c.alvo)(t); r.forEach(x => { nomes[x.id] = x.nome; }); return r; }, multiplo: c.multiplo, mudou, rotulo: c.nome }) : h('span.fraco', 'Sem acesso a esta aplicação');
    case 'links': { let l = arr(v).map(x => ({ ...x })); const el = h('div.pilha'), p = () => el.replaceChildren(...l.map((x, i) => h('div.acoes', h('input.cresce', { type: 'text', value: x.nome || '', placeholder: 'Nome', 'aria-label': 'Nome do link', onchange: e => { x.nome = e.target.value; mudou(l.filter(k => k.url)); } }), h('input.cresce', { type: 'text', value: x.url || '', placeholder: 'https://', 'aria-label': 'Endereço', onchange: e => { x.url = e.target.value; mudou(l.filter(k => k.url)); } }), h('button.botao.mini', { type: 'button', onclick: () => { l.splice(i, 1); p(); mudou(l); } }, 'Tirar'))), h('div', h('button.botao.mini', { type: 'button', onclick: () => { l.push({}); p(); } }, 'Adicionar link'))); p(); return el; }
    case 'subform': { const sf = E.apps.get(c.sub), l = arr(v).map(x => ({ ...x })), el = h('div'), p = () => el.replaceChildren(h('div.rola', h('table', h('thead', h('tr', sf.campos.map(k => h('th', k.nome, k.obrigatorio ? ' *' : '')), h('th'))), h('tbody', l.map((x, i) => h('tr', sf.campos.map(k => h('td', editor(k, x[k.id], n => { x[k.id] = n; mudou(l); }, { nomes }))), h('td', h('button.botao.mini', { type: 'button', onclick: () => { l.splice(i, 1); p(); mudou(l); } }, 'Tirar'))))))), h('button.botao.mini', { type: 'button', onclick: () => { l.push(Object.fromEntries(sf.campos.filter(k => k.padrao && !['agora', 'eu'].includes(k.padrao)).map(k => [k.id, k.padrao]))); p(); mudou(l); } }, 'Adicionar linha')); p(); return el; }
    case 'matriz': { const m = structuredClone(v || {}); return h('div.rola', h('table', h('thead', h('tr', h('th'), c.colunas.map(k => h('th', k.nome)))), h('tbody', c.linhas.map(l => h('tr', h('th', l.nome), c.colunas.map(k => h('td', h('input', { type: c.multiplo ? 'checkbox' : 'radio', name: `${id || c.id}-${l.id}`, 'aria-label': `${l.nome}: ${k.nome}`, checked: arr(m[l.id]).includes(k.id), onchange: e => { m[l.id] = c.multiplo ? (e.target.checked ? [...arr(m[l.id]), k.id] : arr(m[l.id]).filter(x => x !== k.id)) : [k.id]; mudou({ ...m }); } })))))))); }
    default: return h('span');
  }
}
/* Valor de um filtro ou regra, conforme o operador. */
export function editorDeFiltro(c, op, v, mudou) {
  if (!c || ['vazio', 'naoVazio', 'usuarioAtual', 'mudou', 'antesDeAgora'].includes(op)) return h('span');
  if (['ultimosDias', 'proximosDias'].includes(op)) return h('input', { type: 'number', min: 1, value: v ?? '', placeholder: 'dias', 'aria-label': 'Dias', onchange: e => mudou(Number(e.target.value) || null) });
  if (op === 'entre') { const a = [...(Array.isArray(v) ? v : [null, null])], t = { ...c, tipo: ['publicado', 'atualizado'].includes(c.tipo) ? 'data' : c.tipo === 'codigo' ? 'numero' : c.tipo }; return h('div.acoes', [0, 1].map(i => h('div.cresce', editor(t, a[i], n => { a[i] = n; mudou([...a]); })))); }
  if (['ref', 'relacionados'].includes(c.tipo)) { const nomes = [], el = h('div'), alvo = c.alvo || c.app, monta = () => el.replaceChildren(escolha({ valores: arr(v), nomes, fonte: fonteRegistros(alvo), multiplo: true, mudou })); monta(); if (arr(v).length) Promise.all(arr(v).map(i => api('GET', `registros/${i}`).then(r => nomes.push([i, r.titulo]), () => {}))).then(monta); return el; }
  if (['lista', 'usuarios', 'criador'].includes(c.tipo)) return escolha({ valores: arr(v), nomes: c.opcoes ? c.opcoes.map(o => [o.id, o.nome]) : [...E.nomes], fonte: c.opcoes ? t => c.opcoes.filter(o => o.nome.toLowerCase().includes(t.toLowerCase())) : fontePessoas(), multiplo: true, mudou });
  return editor({ ...c, tipo: ['publicado', 'atualizado'].includes(c.tipo) ? 'data' : c.tipo === 'codigo' ? 'numero' : c.tipo === 'estado' ? 'texto' : c.tipo, longo: false }, v, mudou);
}
