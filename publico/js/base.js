/* Peças comuns da tela: elementos, API, textos e avisos. Nada entra na página como HTML. */
import { vazio } from '/motor/comum/condicoes.js';
export { vazio };
export const arr = v => (vazio(v) ? [] : Array.isArray(v) ? v : [v]);

export function h(tag, props, ...filhos) {
  const [t, ...cls] = tag.split('.'), el = document.createElement(t || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { filhos.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'classe') { if (v) el.classList.add(...String(v).split(' ').filter(Boolean)); } else if (k === 'estilo') Object.assign(el.style, v); else if (k in el && !['list', 'form', 'role', 'colspan'].includes(k)) el[k] = v; else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...filhos.flat(9).filter(x => x !== null && x !== undefined && x !== false).map(x => (x instanceof Node ? x : String(x)))); return el;
}
export function s(tag, props = {}, ...filhos) { const el = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(props)) if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v); el.append(...filhos.flat(9).filter(x => x || x === 0)); return el; }

export const E = { apps: new Map(), relatorios: [], paineis: [], espacos: [], pessoas: [], grupos: [] };
export async function api(metodo, caminho, corpo, { bruto = false } = {}) {
  let r; try { r = await fetch(`/api/${caminho}`, { method: metodo, headers: { ...(metodo === 'GET' ? {} : { 'X-Panthera': '1' }), ...(corpo && !(corpo instanceof Blob) ? { 'Content-Type': 'application/json' } : {}) }, body: corpo instanceof Blob ? corpo : corpo ? JSON.stringify(corpo) : undefined }); } catch { throw Object.assign(new Error('Sem conexão com o servidor. Tente de novo.'), { rede: true }); }
  if (r.ok && bruto) return r;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401 && E.eu) { E.eu = null; dispatchEvent(new Event('sair')); } throw Object.assign(new Error(j.erro || 'O servidor não respondeu como esperado'), { codigo: r.status, campos: j.campos }); }
  return j;
}
export async function carregar() {
  const d = await api('GET', 'inicio'); Object.assign(E, d);
  E.apps = new Map(d.apps.map(a => [a.id, { ...a, por: new Map(a.campos.map(c => [c.id, c])) }]));
  E.identidades = [`u:${d.eu.id}`, ...d.eu.grupos.map(g => `g:${g}`)]; E.nomes = new Map([...d.pessoas, ...d.grupos].map(x => [x.id, x.nome])); return E;
}
export const pode = (app, d) => E.eu.admin || !!E.direitos?.[app]?.includes(d);
export const podePagina = x => E.eu.admin || E.eu.paginas.includes(x);
export const app = id => { const a = E.apps.get(id); if (!a) throw new Error('Você não tem acesso a esta aplicação'); return a; };
export const campoDe = (a, k) => { const [x, y] = k.split('.'), c = a.por.get(x); if (!c || !y) return c; const b = E.apps.get(c.alvo || c.app), d = b?.por.get(y); return d && { ...d, id: k, nome: `${c.nome}: ${d.nome}` }; };

let relogio;
export function avisar(m, erro = false) { const el = document.getElementById('aviso'); el.textContent = m; el.className = erro ? 'erro' : ''; el.hidden = false; clearTimeout(relogio); relogio = setTimeout(() => { el.hidden = true; }, erro ? 8000 : 3500); }
/* Roda uma ação com o botão travado, para o clique duplo não repetir o pedido. */
export const acao = fn => async ev => { ev?.preventDefault?.(); const b = ev?.submitter || ev?.currentTarget; if (b?.disabled) return; if (b instanceof HTMLButtonElement) b.disabled = true; try { await fn(ev); } catch (e) { avisar(e.message, true); if (!e.codigo && !e.rede) console.error(e); } finally { if (b instanceof HTMLButtonElement) b.disabled = false; } };
export const botao = (nome, fn, o = {}) => h('button.botao', { type: 'button', onclick: acao(fn), ...o }, nome);
export const elo = (nome, para, o = {}) => h('a', { href: para, ...o }, nome);
export function dialogo(titulo, corpo) { const d = h('dialog', h('h2', titulo), corpo); document.body.append(d); d.addEventListener('close', () => d.remove()); d.showModal(); return d; }
export const confirmar = (texto, sim = 'Confirmar', perigo = true) => new Promise(ok => { const d = dialogo(texto, h('div.acoes', h('button.botao', { classe: perigo ? 'perigo' : 'metal', onclick: () => { ok(true); d.close(); } }, sim), h('button.botao', { onclick: () => d.close() }, 'Cancelar'))); d.addEventListener('close', () => ok(false)); });
export function pedir(titulo, campos, sim = 'Salvar') {
  return new Promise(ok => { const cs = campos.map(c => ({ ...c, el: c.el || (c.opcoes ? h('select', c.opcoes.map(o => h('option', { value: o.id, selected: o.id === c.valor }, o.nome))) : h('input', { type: c.tipo || 'text', value: c.valor ?? '', autocomplete: c.auto || 'off' })) })), f = h('form.pilha', { onsubmit: e => { e.preventDefault(); ok(Object.fromEntries(cs.map(c => [c.id, c.ler ? c.ler() : c.el.value]))); d.close(); } }, cs.map(c => h(c.solto ? 'div.campo' : 'label.campo', h('span.rotulo', c.nome), c.el, c.ajuda && h('span.ajuda', c.ajuda))), h('div.acoes', h('button.botao.metal', sim), h('button.botao', { type: 'button', onclick: () => d.close() }, 'Cancelar'))), d = dialogo(titulo, f); d.addEventListener('close', () => ok(null)); });
}
export const segredo = (titulo, texto, valor) => dialogo(titulo, h('div.pilha', h('p', texto), h('div.segredo', valor), h('div.acoes', botao('Copiar', async () => { await navigator.clipboard.writeText(valor); avisar('Copiado'); }, { classe: 'metal' }), h('button.botao', { onclick: e => e.target.closest('dialog').close() }, 'Fechar'))));

const FUSO = 'America/Sao_Paulo';
export const quando = (v, semHora) => (v ? new Date(v).toLocaleString('pt-BR', { timeZone: FUSO, dateStyle: 'short', ...(semHora ? {} : { timeStyle: 'short' }) }) : '');
export const num = (v, c = {}) => (vazio(v) ? '' : Number(v).toLocaleString('pt-BR', { maximumFractionDigits: c.casas ?? 2 }) + (c.unidade ? (c.unidade === '%' ? '%' : ` ${c.unidade}`) : ''));
export const tamanho = n => (n > 1048576 ? `${num(n / 1048576, { casas: 1 })} MB` : n > 1024 ? `${num(n / 1024, { casas: 0 })} KB` : `${n} bytes`);
export const duracao = hs => (hs < 1 ? `${Math.max(0, Math.round(hs * 60))} min` : hs < 48 ? `${num(hs, { casas: 1 })} h` : `${num(hs / 24, { casas: 1 })} dias`);
export const selo = (nome, cor) => h('span.selo', { classe: cor || 'neutro' }, nome);
export async function baixarResposta(r) { const b = await r.blob(), n = /filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') || '')?.[1] || 'arquivo', a = h('a', { href: URL.createObjectURL(b), download: n }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
export const baixarTexto = (nome, t, tipo = 'application/json') => { const a = h('a', { href: URL.createObjectURL(new Blob([t], { type: tipo })), download: nome }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
export const codificar = o => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
export const decodificar = t => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(t.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))));
export function cabecalho(titulo, ...acoes) { document.title = `${titulo} · Panthera SecOps`; return h('div.cabecalho', h('h1', titulo), h('div.acoes', acoes)); }
export function abas(lista, atual, ir) { return h('div.abas', { role: 'tablist' }, lista.map(([id, nome, falha]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(id === atual), classe: falha ? 'falha' : '', onclick: () => ir(id) }, nome))); }
/* Campo de escolha com busca, usado para pessoas e registros. fonte(texto) devolve [{ id, nome }]. */
export function escolha({ valores = [], nomes, fonte, multiplo, mudou, rotulo }) {
  let sel = [...valores], itens = [], foco = -1, vez = 0, espera; const nome = new Map(nomes);
  const caixa = h('div.escolha'), ent = h('input', { type: 'text', 'aria-label': rotulo || 'Buscar', autocomplete: 'off', placeholder: 'Buscar…' }), ul = h('ul', { role: 'listbox', hidden: true });
  const pinta = () => caixa.replaceChildren(...sel.map(x => h('span.ficha', nome.get(x) ?? '(restrito)', h('button', { type: 'button', 'aria-label': 'Remover', onclick: () => { sel = sel.filter(y => y !== x); pinta(); mudou(sel); } }, '×'))), ent, ul);
  const mostra = () => { ul.replaceChildren(...(itens.length ? itens.map((x, i) => h('li', { role: 'option', 'aria-selected': String(i === foco), onmousedown: e => { e.preventDefault(); pega(x); } }, x.nome)) : [h('li', 'Nada encontrado')])); ul.hidden = false; };
  const busca = async () => { const n = ++vez, r = await Promise.resolve(fonte(ent.value.trim())).catch(e => { avisar(e.message, true); return []; }); if (n !== vez || document.activeElement !== ent) return; itens = r.filter(x => !sel.includes(x.id)).slice(0, 50); foco = itens.length ? 0 : -1; mostra(); };
  const pega = x => { nome.set(x.id, x.nome); sel = multiplo ? [...sel, x.id] : [x.id]; ent.value = ''; ul.hidden = true; pinta(); ent.focus(); mudou(sel); };
  ent.addEventListener('focus', busca); ent.addEventListener('input', () => { clearTimeout(espera); espera = setTimeout(busca, 180); }); ent.addEventListener('blur', () => { vez++; ul.hidden = true; });
  ent.addEventListener('keydown', e => { if (e.key === 'Escape') { ul.hidden = true; } else if (e.key === 'Enter') { e.preventDefault(); if (!ul.hidden && itens[foco]) pega(itens[foco]); } else if (['ArrowDown', 'ArrowUp'].includes(e.key) && itens.length) { e.preventDefault(); foco = (foco + (e.key === 'ArrowDown' ? 1 : -1) + itens.length) % itens.length; mostra(); ul.children[foco]?.scrollIntoView({ block: 'nearest' }); } });
  pinta(); return caixa;
}
export const fontePessoas = c => t => [...E.pessoas.filter(p => !c?.grupos?.length || p.grupos.some(g => c.grupos.includes(g))), ...(c?.grupos?.length ? [] : E.grupos)].filter(x => x.nome.toLowerCase().includes(t.toLowerCase()));
export const fonteRegistros = id => async t => { const a = app(id), r = await api('POST', 'consulta', { definicao: { app: id, colunas: [a.chave], texto: t }, tamanho: 30, total: false }); return r.linhas.map(l => ({ id: l.id, nome: a.chave === 'codigo' ? l.codigo : l.celulas[0].t || l.codigo })); };
export const paraCampo = v => { if (!v) return ''; const d = new Date(v); return new Date(+d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };
