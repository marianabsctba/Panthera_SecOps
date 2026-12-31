/* Painéis por papel, minhas tarefas e avisos. */
import { api, avisar, botao, cabecalho, confirmar, E, elo, h, pedir, podePagina, quando, selo } from './base.js';
import { resultado } from './consulta.js';

export async function paginaPainel(raiz, id, renovar) {
  const lista = E.espacos.flatMap(e => e.paineis.map(p => ({ e, p: E.paineis.find(x => x.id === p) }))).filter(x => x.p), x = lista.find(k => k.p.id === id) || lista[0];
  if (!x) { raiz.append(cabecalho('Início'), h('div.painel', h('p', 'Seu papel ainda não tem painel. Use o menu para abrir as aplicações ou crie o seu.'), botao('Criar painel', () => criar(renovar), { classe: 'metal' }))); return; }
  const p = x.p, meu = p.dono === E.eu.id || (!p.dono && podePagina('paineis'));
  raiz.append(cabecalho(p.nome, lista.length > 1 && h('select', { 'aria-label': 'Trocar de painel', onchange: e => { location.hash = `#/painel/${e.target.value}`; } }, E.espacos.map(e => h('optgroup', { label: e.nome }, e.paineis.map(k => h('option', { value: k, selected: k === p.id }, E.paineis.find(y => y.id === k)?.nome))))), meu && botao('Editar painel', () => editar(raiz, structuredClone(p), renovar)), botao('Novo painel', () => criar(renovar))));
  const g = h('div.grade-painel'); raiz.append(g);
  await Promise.all(p.widgets.map(async w => {
    const el = h('section.widget', { estilo: { gridColumn: `span ${w.largura}` }, classe: w.largura > 6 ? 'inteiro' : '' }); g.append(el);
    if (w.tipo === 'divisor') { el.className = 'widget divisor'; el.append(h('h2', w.nome)); return; }
    if (w.tipo === 'texto') { el.append(h('h2', w.nome || ''), h('p.linhas', w.texto || '')); return; }
    if (w.tipo === 'links') { el.append(h('header', h('h2', w.nome || 'Links')), h('div.botoes-rapidos', (w.itens || []).map(i => h('a.botao', { href: i.para, ...(/^http/.test(i.para) ? { target: '_blank', rel: 'noopener noreferrer' } : {}) }, i.nome)))); return; }
    const r = E.relatorios.find(k => k.id === w.relatorio); if (!r) { el.append(h('p.fraco', 'Relatório indisponível para o seu papel')); return; }
    el.append(h('header', h('h2', elo(r.nome, `#/relatorio/${r.id}`)))); const c = h('div', h('p.fraco', 'Carregando…')); el.append(c); if (r.exibicao === 'numero' && r.descricao) el.append(h('p.fraco', r.descricao));
    try { c.replaceChildren(resultado(r, await api('POST', 'consulta', { id: r.id, tamanho: r.exibicao === 'calendario' ? 200 : 6 }), { max: 7, ordem: [], ...(r.exibicao === 'tabela' ? { pagina: () => { location.hash = `#/relatorio/${r.id}`; } } : {}) })); } catch (e) { c.replaceChildren(h('p.erro', e.message)); }
  }));
}
async function criar(renovar) { const f = await pedir('Novo painel', [{ id: 'nome', nome: 'Nome' }], 'Criar'); if (!f) return; const p = await api('PUT', 'paineis', { nome: f.nome, widgets: [] }); await renovar(); location.hash = `#/painel/${p.id}`; }
function editar(raiz, p, renovar) {
  const el = h('div.pilha'), W = p.widgets, TIP = { relatorio: 'Relatório', links: 'Links', divisor: 'Divisor', texto: 'Texto' };
  const pinta = () => el.replaceChildren(...W.map((w, i) => h('div.painel', h('div.acoes', h('strong', TIP[w.tipo]), w.tipo === 'relatorio' ? h('select.cresce', { 'aria-label': 'Relatório', onchange: e => { w.relatorio = e.target.value; } }, E.relatorios.map(r => h('option', { value: r.id, selected: r.id === w.relatorio }, `${r.nome} (${E.apps.get(r.app)?.nome})`))) : h('input.cresce', { type: 'text', value: w.nome || '', placeholder: 'Título', 'aria-label': 'Título', onchange: e => { w.nome = e.target.value; } }), h('select', { 'aria-label': 'Largura', onchange: e => { w.largura = +e.target.value; } }, [[3, 'um quarto'], [4, 'um terço'], [6, 'metade'], [8, 'dois terços'], [9, 'três quartos'], [12, 'inteira']].map(([n, t]) => h('option', { value: n, selected: n === w.largura }, t))), h('button.botao.mini', { type: 'button', disabled: !i, onclick: () => { [W[i - 1], W[i]] = [W[i], W[i - 1]]; pinta(); } }, 'Subir'), h('button.botao.mini', { type: 'button', disabled: i === W.length - 1, onclick: () => { [W[i + 1], W[i]] = [W[i], W[i + 1]]; pinta(); } }, 'Descer'), h('button.botao.mini', { type: 'button', onclick: () => { W.splice(i, 1); pinta(); } }, 'Tirar')),
    w.tipo === 'texto' && h('textarea', { rows: 3, value: w.texto || '', 'aria-label': 'Texto', onchange: e => { w.texto = e.target.value; } }), w.tipo === 'links' && h('textarea', { rows: 3, 'aria-label': 'Links', placeholder: 'Um por linha: Nome | https://endereço', value: (w.itens || []).map(k => `${k.nome} | ${k.para}`).join('\n'), onchange: e => { w.itens = e.target.value.split('\n').map(l => l.split('|').map(t => t.trim())).filter(l => l[1]).map(([nome, para]) => ({ nome, para })); } }))), h('div.acoes', Object.entries(TIP).map(([t, n]) => botao(`Adicionar ${n.toLowerCase()}`, () => { W.push({ tipo: t, largura: t === 'divisor' ? 12 : 6, ...(t === 'relatorio' ? { relatorio: E.relatorios[0]?.id } : {}) }); pinta(); }))));
  pinta(); const nome = h('input', { type: 'text', value: p.nome, 'aria-label': 'Nome do painel' });
  raiz.replaceChildren(cabecalho('Editar painel', nome, botao('Salvar', async () => { await api('PUT', 'paineis', { ...p, nome: nome.value }); await renovar(); avisar('Painel salvo'); dispatchEvent(new HashChangeEvent('hashchange')); }, { classe: 'metal' }), botao('Cancelar', () => dispatchEvent(new HashChangeEvent('hashchange'))), botao('Excluir', async () => { if (await confirmar(`Excluir o painel "${p.nome}"?`, 'Excluir')) { await api('DELETE', `paineis/${p.id}`); await renovar(); location.hash = '#/'; } }, { classe: 'perigo' })), el);
}
export async function paginaTarefas(raiz) {
  raiz.append(cabecalho('Minhas tarefas')); const r = await api('GET', 'tarefas'), t = (nome, l, vazio) => h('div.painel', h('h2', `${nome} (${l.length})`), l.length ? h('div.rola', h('table', h('thead', h('tr', ['Código', 'Título', 'Onde', 'Status', 'Prioridade', 'Prazo'].map(x => h('th', x)))), h('tbody', l.map(x => h('tr', h('td.codigo', elo(x.codigo, `#/registro/${x.id}`)), h('td', elo(x.titulo, `#/registro/${x.id}`)), h('td.fraco', x.aplicacao), h('td', selo(x.status, x.cor)), h('td', x.prioridade), h('td', x.prazo ? h('span', { classe: Date.parse(x.prazo) < Date.now() ? 'erro' : '' }, quando(x.prazo)) : '')))))) : h('p.vazio', vazio));
  raiz.append(t('Comigo', r.comigo, 'Nada com você agora'), t('Na fila do meu grupo, sem responsável', r.fila, 'A fila está vazia'));
}
export async function paginaAvisos(raiz, contar) {
  const r = await api('GET', 'avisos'); contar(r.naoLidos);
  raiz.append(cabecalho('Avisos', r.naoLidos > 0 && botao('Marcar todos como lidos', async () => { contar((await api('POST', 'avisos', {})).naoLidos); dispatchEvent(new HashChangeEvent('hashchange')); })), h('div.painel', r.lista.length ? h('table', h('tbody', r.lista.map(a => h('tr', h('td.codigo.fraco', quando(a.quando)), h('td', a.registro ? h('a', { href: `#/registro/${a.registro}`, estilo: { fontWeight: a.lido ? 400 : 600 }, onclick: () => { if (!a.lido) api('POST', 'avisos', { id: a.id }).then(x => contar(x.naoLidos), () => {}); } }, a.assunto) : a.assunto, a.corpo && h('div.fraco', a.corpo)))))) : h('p.vazio', 'Nenhum aviso')));
}
