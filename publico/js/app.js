/* Entrada, menu e rotas da tela. */
import { acao, api, avisar, botao, cabecalho, carregar, confirmar, dialogo, E, elo, h, pedir, pode, podePagina, quando, s, segredo } from './base.js';
import { paginaAvisos, paginaPainel, paginaTarefas } from './painel.js';
import { paginaBusca, paginaProcurar, paginaRelatorios } from './consulta.js';
import { paginaRegistro } from './registro.js';

const raiz = document.getElementById('raiz'); let main, sujo = false, vez = 0, atual = location.hash;
const assinatura = () => h('div.assinatura', 'Be Safe Academy | Powered by', h('b', 'Mariana BS'));
addEventListener('beforeunload', e => { if (sujo) e.preventDefault(); });

function entrada(msg = '', segundo = false) {
  E.eu = null; document.title = 'Panthera SecOps'; const erro = h('p.erro', { role: 'alert' }, msg), sso = h('div');
  const f = segundo ? h('form.pilha', { onsubmit: acao(async e => { try { await api('POST', 'segundo', { codigo: e.target.codigo.value }); await comecar(); } catch (x) { erro.textContent = x.message; } }) }, h('label.campo', h('span.rotulo', 'Código do aplicativo ou de recuperação'), h('input', { name: 'codigo', type: 'text', autocomplete: 'one-time-code', required: true })), erro, h('button.botao.metal', 'Confirmar'), h('button.botao', { type: 'button', onclick: () => entrada() }, 'Voltar'))
    : h('form.pilha', { onsubmit: acao(async e => { try { const r = await api('POST', 'entrar', { login: e.target.login.value, senha: e.target.senha.value }); if (r.segundo) entrada('', true); else await comecar(); } catch (x) { erro.textContent = x.message; } }) }, h('label.campo', h('span.rotulo', 'Login'), h('input', { name: 'login', type: 'text', autocomplete: 'username', required: true })), h('label.campo', h('span.rotulo', 'Senha'), h('input', { name: 'senha', type: 'password', autocomplete: 'current-password', required: true })), erro, h('button.botao.metal', 'Entrar'), sso);
  raiz.replaceChildren(h('div.entrada', h('div.caixa', h('img.logo', { src: 'img/pantera.webp', alt: '' }), h('h1', 'Panthera SecOps'), f, assinatura()))); f.querySelector('input').focus();
  if (!segundo) api('GET', 'publico').then(r => { for (const x of r.entradas) sso.append(h('a.botao', { href: x.ir, estilo: { width: '100%', marginBottom: '8px' } }, `Entrar com ${x.nome}`)); if (r.rede) f.prepend(h('p.fraco', `Use o login e a senha da ${r.rede}.`)); }, () => {});
}
const contar = n => { E.naoLidos = n; const el = document.getElementById('n-avisos'); if (el) { el.textContent = n > 99 ? '99+' : n; el.hidden = !n; } };
function moldura() {
  const grupos = new Map(); for (const a of E.apps.values()) if (a.tipo !== 'subformulario' && pode(a.id, 'R')) (grupos.get(a.grupo || 'Outras') || grupos.set(a.grupo || 'Outras', []).get(a.grupo || 'Outras')).push(a);
  const it = (n, p) => h('a.menu-item', { href: p }, n), adm = [E.eu.admin && ['Aplicações', '#/admin/apps'], E.eu.admin && ['Usuários e papéis', '#/admin/acesso'], podePagina('feeds') && ['Feeds de dados', '#/admin/feeds'], podePagina('modelos') && ['Modelos do Word', '#/admin/modelos'], podePagina('fluxos') && ['Workflows em curso', '#/admin/fluxos'], E.eu.admin && ['Segurança', '#/admin/seguranca'], podePagina('auditoria') && ['Auditoria', '#/admin/auditoria'], E.eu.admin && ['Saúde e filas', '#/admin/saude'], E.eu.admin && ['Pacotes', '#/admin/pacotes']].filter(Boolean);
  const q = h('input', { type: 'search', placeholder: 'Buscar em tudo', 'aria-label': 'Buscar em tudo' }), menu = h('div', { id: 'menu' }, h('nav', { 'aria-label': 'Principal' }, h('details', { open: true }, h('summary', 'Trabalho'), it('Início', '#/'), it('Minhas tarefas', '#/tarefas'), it('Relatórios', '#/relatorios')), [...grupos].map(([g, l], i) => h('details', { open: i === 0, 'data-grupo': g }, h('summary', g), l.map(a => it(a.nome, `#/app/${a.id}`)))), adm.length > 0 && h('details', { open: E.eu.admin, 'data-grupo': 'adm' }, h('summary', 'Administração'), adm.map(([n, p]) => it(n, p)))), assinatura());
  main = h('main', { tabIndex: -1 });
  raiz.replaceChildren(h('header.barra-metal', h('button.no-topo', { id: 'abrir-menu', type: 'button', 'aria-label': 'Menu', onclick: () => menu.classList.toggle('aberto') }, '☰'), h('a.marca', { href: '#/' }, h('img', { src: 'img/pantera.webp', alt: '' }), h('span', 'Panthera SecOps')), h('form', { role: 'search', onsubmit: e => { e.preventDefault(); if (q.value.trim()) location.hash = `#/procurar/${encodeURIComponent(q.value.trim())}`; } }, q), h('a.no-topo', { href: '#/avisos' }, 'Avisos', h('span.conta-aviso', { id: 'n-avisos', hidden: true })), h('a.no-topo.nome-eu', { href: '#/conta' }, E.eu.nome), botao('Sair', async () => { await api('POST', 'sair').catch(() => {}); sujo = false; entrada(); }, { className: 'no-topo' })), menu, main);
  contar(E.naoLidos);
}
export async function renovar() { await carregar(); moldura(); }
async function comecar() { await carregar(); if (E.eu.trocar) return trocarSenha(true); if (E.eu.exigeMfa) return obrigarMfa(); moldura(); await rota(); }
function trocarSenha(forcada) {
  const f = h('form.pilha', { onsubmit: acao(async e => { const { atual: a, nova, repete } = e.target; if (nova.value !== repete.value) throw new Error('As senhas novas não são iguais'); await api('POST', 'senha', { atual: a.value, nova: nova.value }); if (!forcada) document.querySelector('dialog')?.close(); entrada('Senha trocada. Entre com a nova.'); }) }, forcada && h('p', 'Crie a sua senha para continuar.'), [['atual', 'Senha atual', 'current-password'], ['nova', 'Senha nova, com 12 caracteres ou mais', 'new-password'], ['repete', 'Repita a senha nova', 'new-password']].map(([n, t, au]) => h('label.campo', h('span.rotulo', t), h('input', { name: n, type: 'password', autocomplete: au, required: true }))), h('button.botao.metal', 'Trocar senha'));
  if (forcada) raiz.replaceChildren(h('div.entrada', h('div.caixa', h('img.logo', { src: 'img/pantera.webp', alt: '' }), f, assinatura()))); else dialogo('Trocar senha', f);
}
async function ativarMfa(depois) {
  const m = await api('POST', 'mfa', {}), d = dialogo('Ativar segundo fator', h('form.pilha', { onsubmit: acao(async e => { const r = await api('POST', 'mfa', { pacote: m.pacote, codigo: e.target.codigo.value }); d.close(); const janela = segredo('Códigos de recuperação', 'Guarde em lugar seguro. Cada um vale uma vez, se você perder o aparelho. Eles não aparecem de novo.', r.recuperacao.join('\n')); janela.addEventListener('close', depois); }) }, h('p', 'Aponte o aplicativo autenticador do celular para este código.'), s('svg', { class: 'qr', viewBox: `0 0 ${m.qr.lado} ${m.qr.lado}`, role: 'img', 'aria-label': 'QR Code do segundo fator. Se não puder ler, use a chave escrita abaixo.', 'shape-rendering': 'crispEdges' }, s('rect', { width: '100%', height: '100%', fill: '#fff' }), s('path', { d: m.qr.d, fill: '#000' })), h('details', h('summary', 'Não consigo ler o código'), h('div.pilha', h('p', 'Adicione uma conta no aplicativo com esta chave (tipo: baseada em tempo).'), h('div.segredo', m.segredo.match(/.{1,4}/g).join(' ')), h('a', { href: m.endereco }, 'Abrir no aplicativo deste aparelho'))), h('label.campo', h('span.rotulo', 'Código de 6 números que o aplicativo mostra'), h('input', { name: 'codigo', type: 'text', inputMode: 'numeric', autocomplete: 'one-time-code', required: true })), h('button.botao.metal', 'Ativar')));
}
function obrigarMfa() { raiz.replaceChildren(h('div.entrada', h('div.caixa.pilha', h('h1', 'Segundo fator'), h('p', 'A organização exige um segundo fator para entrar.'), botao('Configurar agora', () => ativarMfa(() => comecar()), { classe: 'metal' }), assinatura()))); }
async function paginaConta(el) {
  const ts = await api('GET', 'tokens');
  el.append(cabecalho('Minha conta'), h('div.painel', h('h2', E.eu.nome), h('p', `Login: ${E.eu.login}`), h('p', `Papéis: ${E.eu.papeis.join(', ') || 'nenhum'}`), h('p', `Segundo fator: ${E.eu.mfa ? 'ativo' : 'desativado'}`), h('div.acoes', { estilo: { marginTop: '12px' } }, botao('Trocar senha', () => trocarSenha(false)), botao(E.eu.mfa ? 'Trocar o segundo fator' : 'Ativar segundo fator', () => ativarMfa(async () => { await renovar(); rota(); })))),
    h('div.painel', h('div.cabecalho', h('h2', 'Tokens de API'), botao('Novo token', async () => { const f = await pedir('Novo token de API', [{ id: 'nome', nome: 'Para que serve' }, { id: 'dias', nome: 'Validade em dias', tipo: 'number', valor: 90 }], 'Criar'); if (!f) return; const r = await api('POST', 'tokens', f); segredo('Token criado', 'Copie agora: ele não aparece de novo. Tem os mesmos acessos que você.', r.token).addEventListener('close', () => rota()); }, { classe: 'metal' })), ts.length ? h('table', h('thead', h('tr', ['Nome', 'Criado', 'Vence', 'Último uso', ''].map(x => h('th', x)))), h('tbody', ts.map(t => h('tr', h('td', t.nome), h('td', quando(t.criado)), h('td', quando(t.vence)), h('td', quando(t.usado) || 'nunca'), h('td', botao('Excluir', async () => { if (await confirmar(`Excluir o token "${t.nome}"? O que usa ele para de funcionar.`, 'Excluir')) { await api('DELETE', `tokens/${t.id}`); rota(); } }, { classe: 'mini perigo' })))))) : h('p.fraco', 'Nenhum token')));
}
async function rota() {
  if (!main?.isConnected || !E.eu) return;
  const n = ++vez, [cam, ...resto] = location.hash.replace(/^#\/?/, '').split('?'), ps = cam.split('/').map(decodeURIComponent), query = new URLSearchParams(resto.join('?')); atual = location.hash; sujo = false;
  const el = h('div'); document.getElementById('menu').classList.remove('aberto');
  const aqui = ps[0] === 'busca' || ps[0] === 'novo' ? `#/app/${ps[1]}` : ps[0] === 'admin' ? `#/admin/${ps[1]}` : ps[0] === 'painel' ? '#/' : ps[0] === 'relatorio' ? '#/relatorios' : `#/${cam}`;
  const marca = p => { for (const a of document.querySelectorAll('.menu-item')) { const s = a.getAttribute('href') === p; s ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); if (s) a.closest('details').open = true; } }; marca(aqui);
  try {
    switch (ps[0]) {
      case '': case 'painel': await mostra(paginaPainel(el, ps[1], renovar), true); break;
      case 'tarefas': await mostra(paginaTarefas(el)); break; case 'avisos': await mostra(paginaAvisos(el, contar)); break; case 'relatorios': paginaRelatorios(el); await mostra(); break; case 'conta': await mostra(paginaConta(el)); break; case 'procurar': await mostra(paginaProcurar(el, ps.slice(1).join('/'))); break;
      case 'app': await mostra(paginaBusca(el, ps[1])); break; case 'busca': await mostra(paginaBusca(el, ps[1], ps[2])); break;
      case 'relatorio': { const r = E.relatorios.find(x => x.id === ps[1]); if (!r) throw new Error('Relatório não encontrado'); await mostra(paginaBusca(el, null, null, r)); break; }
      case 'registro': await mostra(paginaRegistro(el, ps[1], { query, sujo: x => { sujo = x; } })); { const a = document.querySelector('.migalha a')?.getAttribute('href'); if (a) marca(a); } break;
      case 'novo': await mostra(paginaRegistro(el, null, { novoEm: ps[1], query, sujo: x => { sujo = x; } })); break;
      case 'admin': await mostra((await import('./admin.js')).paginaAdmin(el, ps.slice(1), { renovar, rota, sujo: x => { sujo = x; } })); break;
      default: throw new Error('Página não encontrada');
    }
  } catch (e) { if (n === vez && E.eu) main.replaceChildren(h('div.painel', h('h1', 'Não deu para abrir'), h('p', e.message), elo('Voltar ao início', '#/'))); if (!e.codigo) console.error(e); }
  /* Descarta a página que demorou se a pessoa já foi para outra. */
  async function mostra(p, ja) { if (ja && n === vez) { main.replaceChildren(...[el]); scrollTo(0, 0); } await p; if (n === vez && !ja) { main.replaceChildren(el); scrollTo(0, 0); } }
}
addEventListener('hashchange', async () => {
  if (sujo && location.hash !== atual) { const para = location.hash; history.replaceState(null, '', atual); if (!await confirmar('Há mudanças que não foram salvas. Sair mesmo assim?', 'Sair sem salvar')) return; sujo = false; history.pushState(null, '', para); }
  rota();
});
addEventListener('sair', () => entrada('Sua sessão terminou. Entre de novo.'));
setInterval(async () => { if (!E.eu || document.hidden) return; try { const r = await api('GET', 'pulso'); contar(r.naoLidos); if (r.versaoMeta !== E.versaoMeta && !sujo && !document.querySelector('dialog')) { await renovar(); rota(); } } catch { /* sem rede: tenta no próximo */ } }, 45000);
comecar().catch(e => { const m = /^#\/entrar\/(.+)/.exec(location.hash); if (m) history.replaceState(null, '', '#/'); entrada(m ? decodeURIComponent(m[1]) : e.codigo === 401 ? '' : e.message); });
