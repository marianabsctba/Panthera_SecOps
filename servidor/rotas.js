/* API da tela. Cada rota recebe { p, feeds, acesso, u, corpo, partes, url } e devolve JSON. */
import { createHash } from 'node:crypto';
import { arr, Erro, Plataforma } from '../motor/plataforma.js';
import { conferirAuditoria, Trabalho } from '../motor/trabalho.js';
import { analisar, calcular, camposUsados, NOMES_FUNCOES } from '../motor/formula.js';
import { buscaGlobal, executar } from '../motor/relatorios.js';
import { csv, xlsx } from '../motor/planilha.js';
import { abrirModelo, analisarModelo, exemplo, juntos, MAX_MODELO, separados, TIPO_DOCX } from '../motor/documento.js';
import { zip } from '../motor/zip.js';
import { DE_FORA, interpretar } from '../motor/feeds.js';
import { cifrarSegredo, mesmoDestino, validar } from './conectores.js';
import { vazio } from '../motor/comum/condicoes.js';
import { validarFluxo } from '../motor/fluxo.js';
import { aleatorio, cifrar, parametros, resumo } from './acesso.js';

const soAdmin = u => { if (!u.admin) throw new Erro('Só administradores podem fazer isso', 403); };
const pagina = (u, x) => { if (!u.admin && !u.paginas.has(x)) throw new Erro('Seu papel não dá acesso a esta página', 403); };
const novoId = () => `x${aleatorio(9).toLowerCase().replace(/[^a-z0-9]/g, '0')}`;
const so = (o, ks) => Object.fromEntries(ks.filter(k => o[k] !== undefined && o[k] !== null).map(k => [k, o[k]]));
const MAX_EXPORTA = 50000, MAX_LOTE = 500, MAX_DOCS = 300;
/* Modelo do Word: quem lê a aplicação usa, a menos que o modelo seja só de alguns grupos. */
const veMod = (p, u, m) => u.admin || (p.apps.has(m.app) && p.pode(u, m.app, 'R') && (!m.grupos?.length || m.grupos.some(g => u.grupos.has(g))));
const modelos = (p, u) => p.listar('modelo').filter(m => p.apps.has(m.app) && veMod(p, u, m)).map(({ id, app, nome, descricao }) => ({ id, app, nome, descricao }));
const modeloDe = (p, u, id) => { const m = p.objeto('modelo', id); if (!m || !p.apps.has(m.app) || !veMod(p, u, m)) throw new Erro('Modelo não encontrado', 404); return m; };
const arquivoDe = async (t, m) => (await t.um('SELECT dados FROM modelos WHERE sha256=$1', [m.sha256]))?.dados || (() => { throw new Erro('O arquivo deste modelo não está no banco', 404); })();
const gravarModelo = async (p, t, m, dados) => { if (dados) await t.q('INSERT INTO modelos VALUES($1,$2) ON CONFLICT DO NOTHING', [m.sha256, dados]); await p.gravarObjeto(t, 'modelo', m); await varrerModelos(t); };
const varrerModelos = t => t.q("DELETE FROM modelos m WHERE NOT EXISTS (SELECT 1 FROM objetos o WHERE o.tipo='modelo' AND o.dados->>'sha256'=m.sha256)");
const limpo = s => String(s).normalize('NFD').replace(/[^\w .-]/g, '').trim().replace(/\s+/g, '-').slice(0, 80) || 'documento';

function metaPara(p, u, a) {
  const m = Plataforma.limpo(a);
  if (u.admin) return m;
  const { avisos, ...r } = m;
  return { ...r, campos: m.campos.filter(c => p.leCampo(u, c)).map(({ formula, ...c }) => ({ ...c, ...(formula ? { formula: true } : {}) })) };
}
const veRel = (p, u, r) => p.apps.has(r.app) && p.pode(u, r.app, 'R') && (u.admin || r.dono === u.id || (r.escopo !== 'pessoal' && (r.escopo === 'global' && !r.grupos?.length || (r.grupos || []).some(g => u.grupos.has(g)))));
const relatorio = (p, u, id) => { const r = p.objeto('relatorio', id); if (!r || !veRel(p, u, r)) throw new Erro('Relatório não encontrado', 404); return r; };
const relatorios = (p, u) => p.listar('relatorio').filter(r => veRel(p, u, r)).map(r => ({ ...r, meu: r.dono === u.id }));
const vePainel = (u, x) => u.admin && !x.dono || x.dono === u.id || !x.dono && (!x.grupos?.length || x.grupos.some(g => u.grupos.has(g)));
const naoLidos = async (p, u) => (await p.banco.um('SELECT count(*) n FROM avisos WHERE usuario=$1 AND NOT lido', [u.id])).n;
const vistaDepois = (p, u, id) => p.ler(u).pegar(id).then(r => p.ler(u).vista(r), e => { if (e.codigo === 404) return { semAcesso: true }; throw e; });
const gravar = async (p, u, id, fn) => { await p.trabalhar(u, fn); return vistaDepois(p, u, id); };

/* A senha guardada só continua valendo para o mesmo servidor e usuário. */
function segredoDoFeed(antes, f, novo) {
  if (novo) return cifrarSegredo(novo); if (!antes?.segredo) { if (f.tipo === 'js') return undefined; throw new Erro('Informe a senha'); }
  if (antes.tipo !== f.tipo || !mesmoDestino(antes.conexao, f.conexao)) throw new Erro(f.tipo === 'js' ? 'Os endereços permitidos mudaram. Digite a senha de novo.' : 'O servidor ou o usuário mudou. Digite a senha de novo.'); return antes.segredo;
}
export const ROTAS = {
  'GET inicio': async ({ p, u, quem, acesso }) => {
    const paineis = p.listar('painel').filter(x => vePainel(u, x)), ids = new Set(paineis.map(x => x.id)), meus = paineis.filter(x => x.dono).map(x => x.id);
    const espacos = p.listar('espaco').map(e => ({ ...e, paineis: e.paineis.filter(x => ids.has(x)) })).filter(e => e.paineis.length);
    if (meus.length) espacos.push({ id: 'meus', nome: 'Meus painéis', paineis: meus });
    return {
      eu: { id: u.id, nome: u.nome, login: u.login, admin: u.admin, grupos: [...u.grupos], paginas: [...u.paginas], trocar: quem.trocar, mfa: quem.mfa, exigeMfa: quem.exigeMfa, papeis: u.papeis.map(x => p.objeto('papel', x).nome) }, direitos: u.admin ? null : u.direitos,
      apps: [...p.apps.values()].filter(a => a.tipo === 'subformulario' || p.pode(u, a.id, 'R') || p.pode(u, a.id, 'C')).map(a => metaPara(p, u, a)),
      espacos, paineis, relatorios: relatorios(p, u), modelos: modelos(p, u), assinaturas: p.listar('assinatura').filter(a => a.dono === u.id), correio: !!p.correio, naoLidos: await naoLidos(p, u),
      pessoas: [...p.usuarios.values()].filter(x => x.ativo).map(x => ({ id: `u:${x.id}`, nome: x.nome, grupos: x.grupos })), grupos: p.listar('grupo').map(g => ({ id: `g:${g.id}`, nome: g.nome })), versaoMeta: p.versoes.meta,
    };
  },
  'POST senha': async ({ acesso, u, corpo }) => { await acesso.trocarSenha(u.id, corpo.atual, corpo.nova); return { ok: true }; },
  'POST mfa': ({ acesso, u, corpo }) => (corpo.pacote ? acesso.confirmarMfa(u.id, corpo.pacote, corpo.codigo) : acesso.iniciarMfa(u.id, u.login)),
  'GET tokens': ({ p, u }) => p.banco.q('SELECT id,nome,criado,vence,usado FROM tokens WHERE usuario=$1 ORDER BY id DESC', [u.id]),
  'POST tokens': async ({ p, u, corpo }) => { const dias = Number(corpo.dias) || 90; if (!corpo.nome?.trim() || dias < 1 || dias > 365) throw new Erro('Informe um nome e a validade, de 1 a 365 dias'); const token = `pso_${aleatorio()}`; await p.banco.q("INSERT INTO tokens(usuario,nome,resumo,criado,vence) VALUES($1,$2,$3,now(),now()+($4||' days')::interval)", [u.id, corpo.nome.trim().slice(0, 80), resumo(token), String(dias)]); await p.trabalhar(u, w => w.auditar('criar token de API', corpo.nome.trim().slice(0, 80), `${dias} dias`)); return { token }; },
  'DELETE tokens/:id': async ({ p, u, partes }) => { await p.banco.q('DELETE FROM tokens WHERE id=$1 AND usuario=$2', [Number(partes[1]) || 0, u.id]); await p.trabalhar(u, w => w.auditar('excluir token de API', partes[1])); return { ok: true }; },

  'GET busca': ({ p, u, url }) => buscaGlobal(p.ler(u), url.searchParams.get('q') || ''),
  'POST consulta': async ({ p, u, corpo }) => { const d = corpo.id ? { ...relatorio(p, u, corpo.id), ...(corpo.texto ? { texto: corpo.texto } : {}), ...(corpo.ordem ? { ordem: corpo.ordem } : {}) } : corpo.definicao; if (!d) throw new Erro('Falta a definição da busca'); return { definicao: d, ...await executar(p.ler(u), d, { pagina: corpo.pagina, tamanho: corpo.tamanho }) }; },
  'POST exportar': async ({ p, u, corpo }) => {
    const d = corpo.id ? relatorio(p, u, corpo.id) : corpo.definicao; if (!d) throw new Erro('Falta a definição da busca');
    const r = await executar(p.ler(u), d, { tamanho: MAX_EXPORTA, max: MAX_EXPORTA }), x = corpo.formato === 'xlsx';
    await p.trabalhar(u, w => w.auditar('exportar', p.app(d.app).nome, `${d.nome || 'busca'}; ${r.linhas?.length ?? r.categorias?.length ?? 1} linhas`));
    return { arquivo: x ? xlsx(r) : Buffer.from(csv(r)), nome: `${d.app}.${x ? 'xlsx' : 'csv'}`, tipo: x ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv; charset=utf-8', cortado: r.tipo === 'lista' && r.total > MAX_EXPORTA };
  },
  /* Mala direta em Word: um registro, os marcados ou o resultado de uma busca. */
  'POST documentos': async ({ p, u, corpo }) => {
    const m = modeloDe(p, u, corpo.modelo), w = p.ler(u); let ids = [...new Set(arr(corpo.ids).map(Number))], total = ids.length;
    if (corpo.definicao) { const { app, texto, filtros, logica, ordem } = corpo.definicao; if (app !== m.app) throw new Erro('Este modelo é de outra aplicação'); const r = await executar(w, { app, texto, filtros, logica, ordem, colunas: [p.app(app).chave] }, { tamanho: MAX_DOCS, max: MAX_DOCS }); ids = r.linhas.map(l => l.id); total = r.total; }
    if (!ids.length) throw new Erro('Nenhum registro para gerar'); if (total > MAX_DOCS) throw new Erro(`São ${total} registros. O limite é ${MAX_DOCS} por vez: use um filtro.`);
    const rs = (await w.varios(ids)).filter(r => r.app === m.app); if (rs.length !== ids.length) throw new Erro('Registro não encontrado', 404);
    const b = await arquivoDe(p.banco, m), varios = rs.length > 1 && corpo.separados, nome = limpo(m.nome); let arquivo;
    if (varios) { const l = []; for await (const x of separados(w, b, rs)) l.push([`${p.codigo(x.r)}-${nome}.docx`, x.arquivo]); arquivo = zip(l); } else if (rs.length === 1) arquivo = (await separados(w, b, rs).next()).value.arquivo; else arquivo = await juntos(w, b, rs);
    await p.trabalhar(u, x => x.auditar('gerar documento', rs.length === 1 ? p.codigo(rs[0]) : p.app(m.app).nome, `${m.nome}; ${rs.length} ${rs.length === 1 ? 'registro' : 'registros'}`));
    return { arquivo, nome: `${rs.length === 1 ? `${p.codigo(rs[0])}-` : ''}${nome}.${varios ? 'zip' : 'docx'}`, tipo: varios ? 'application/zip' : TIPO_DOCX };
  },
  'GET admin/modelos': async ({ p, u }) => { pagina(u, 'modelos'); return p.listar('modelo').filter(m => p.apps.has(m.app) && p.pode(u, m.app, 'R')); },
  'PUT admin/modelos': async ({ p, u, corpo }) => {
    pagina(u, 'modelos'); const antes = corpo.id && p.objeto('modelo', corpo.id); if (corpo.id && !antes) throw new Erro('Modelo não encontrado', 404); const app = p.app(antes?.app || corpo.app); if (app.tipo === 'subformulario') throw new Erro('Escolha uma aplicação'); p.exigir(u, app.id, 'R');
    if (!String(corpo.nome || '').trim()) throw new Erro('Dê um nome ao modelo'); const dados = corpo.arquivo ? Buffer.from(String(corpo.arquivo), 'base64') : null; if (!dados && !antes) throw new Erro('Escolha o arquivo do Word'); if (dados?.length > MAX_MODELO) throw new Erro(`O modelo passa de ${MAX_MODELO / 1e6} MB`);
    const a = dados && analisarModelo(p, app, dados); if (a && !a.usa.length) throw new Erro('O modelo não tem nenhum campo da aplicação. Escreva o nome do campo entre colchetes, como [Código].');
    const m = { id: antes?.id || novoId(), app: app.id, nome: String(corpo.nome).trim().slice(0, 120), descricao: String(corpo.descricao || '').slice(0, 500), grupos: arr(corpo.grupos).filter(g => p.objeto('grupo', g)), ...(dados ? { sha256: createHash('sha256').update(dados).digest('hex'), tamanho: dados.length, ...a } : { sha256: antes.sha256, tamanho: antes.tamanho, usa: antes.usa, sem: antes.sem, cabecalho: antes.cabecalho }) };
    await p.mudarMeta(async t => { await gravarModelo(p, t, m, dados); await auditar(p, t, u, 'gravar modelo', m.nome, m.sha256); }); return m;
  },
  'DELETE admin/modelos/:id': async ({ p, u, partes }) => { pagina(u, 'modelos'); const m = p.objeto('modelo', partes[2]); if (!m || !p.pode(u, m.app, 'R')) throw new Erro('Modelo não encontrado', 404); await p.mudarMeta(async t => { await p.apagarObjeto(t, 'modelo', m.id); await varrerModelos(t); await auditar(p, t, u, 'excluir modelo', m.nome); }); return { ok: true }; },
  'GET admin/modelos/:id/arquivo': async ({ p, u, partes }) => { pagina(u, 'modelos'); const m = p.objeto('modelo', partes[2]); if (!m || !p.pode(u, m.app, 'R')) throw new Erro('Modelo não encontrado', 404); return { arquivo: await arquivoDe(p.banco, m), nome: `${limpo(m.nome)}.docx`, tipo: TIPO_DOCX }; },
  'GET admin/modelos/:app/exemplo': async ({ p, u, partes }) => { pagina(u, 'modelos'); const app = p.app(partes[2]); p.exigir(u, app.id, 'R'); return { arquivo: exemplo(p, u, app), nome: `modelo-${app.id}.docx`, tipo: TIPO_DOCX }; },
  /* Alteração em massa: cada registro em sua transação, com as mesmas regras da tela. */
  'POST lote': async ({ p, u, corpo }) => {
    const ids = [...new Set(arr(corpo.ids))].slice(0, MAX_LOTE + 1); if (!ids.length || ids.length > MAX_LOTE) throw new Erro(`Escolha de 1 a ${MAX_LOTE} registros`);
    const r = { feitos: 0, erros: [] };
    for (const id of ids) try { await p.trabalhar(u, w => (corpo.excluir ? w.excluir(id) : corpo.acao ? w.agir(id, corpo.acao) : w.salvar(null, id, corpo.valores || {}, { origem: 'alteração em massa', exigir: false }))); r.feitos++; } catch (e) { if (!e.codigo) throw e; r.erros.push({ id, erro: e.message }); }
    await p.trabalhar(u, w => w.auditar(corpo.excluir ? 'excluir em massa' : 'alterar em massa', '', `${r.feitos} de ${ids.length}`)); return r;
  },
  'POST importar': async ({ p, feeds, u, corpo }) => {
    const a = p.app(corpo.app); p.exigir(u, a.id, 'C'); if (corpo.chave?.length) p.exigir(u, a.id, 'U');
    const itens = interpretar(String(corpo.texto || ''), 'csv'); if (!itens.length) throw new Erro('A planilha não tem linhas');
    if (corpo.simular) return { colunas: Object.keys(itens[0]), total: itens.length, amostra: itens.slice(0, 3), sugestao: Object.keys(itens[0]).map(k => { const c = a.porNome.get(k.toLowerCase()) || a.por.get(k); return { de: k, para: c && !c.formula && !c.metrica && !c.travado && ['texto', 'numero', 'data', 'lista', 'ref', 'ip'].includes(c.tipo) ? c.id : '' }; }) };
    if (itens.length > 5000) throw new Erro('Pela tela, envie até 5.000 linhas. Para mais, use um feed.');
    const r = await feeds.receber({ nome: 'importação de planilha', alvo: a.id, mapa: arr(corpo.mapa).filter(m => m.para), chave: corpo.chave, politica: 'ambos' }, itens, { quem: u });
    await p.trabalhar(u, w => w.auditar('importar planilha', a.nome, `${r.criados} criados, ${r.atualizados} atualizados, ${r.falhas} falhas`)); return r;
  },

  'GET registros/:id': async ({ p, u, partes }) => { const w = p.ler(u); return w.vista(await w.pegar(partes[1])); },
  'POST registros/:app': async ({ p, u, partes, corpo }) => { const r = await p.trabalhar(u, w => w.salvar(partes[1], null, corpo.valores || {})), v = await vistaDepois(p, u, r.id); return v.semAcesso ? { ...v, codigo: p.codigo(r) } : v; },
  'PUT registros/:id': ({ p, u, partes, corpo }) => gravar(p, u, partes[1], w => w.salvar(null, partes[1], corpo.valores || {}, { versao: corpo.versao })),
  'DELETE registros/:id': async ({ p, u, partes }) => { await p.trabalhar(u, w => w.excluir(partes[1])); return { ok: true }; },
  'GET registros/:id/historico': ({ p, u, partes }) => p.ler(u).historico(partes[1]),
  'GET registros/:id/relacionados/:campo': async ({ p, u, partes, url }) => {
    const w = p.ler(u), r = await w.pegar(partes[1]), c = p.app(r.app).por.get(partes[3]); if (c?.tipo !== 'relacionados' || !p.leCampo(u, c)) throw new Erro('Campo não encontrado', 404);
    if (!p.pode(u, c.app, 'R')) return { tipo: 'lista', total: 0, colunas: [], linhas: [], restrito: true };
    const a = p.app(c.app); return executar(w, { app: c.app, colunas: (c.colunas || a.lista || [a.chave]).filter(k => p.leCaminho(u, a, k)), filtros: [{ campo: c.campo, op: 'igual', valor: [r.id] }], ordem: a.por.has('ordem') ? [{ campo: 'ordem' }] : [] }, { pagina: +url.searchParams.get('pagina') || 1, tamanho: 10 });
  },
  'POST registros/:id/acao': ({ p, u, partes, corpo }) => gravar(p, u, partes[1], w => w.agir(partes[1], corpo.acao, corpo.versao)),
  'POST registros/:id/vincular': ({ p, u, partes, corpo }) => gravar(p, u, partes[1], w => w.vincular(partes[1], corpo.campo, corpo.alvo, corpo.ligar !== false)),
  'POST registros/:id/votar': ({ p, u, partes, corpo }) => gravar(p, u, partes[1], w => w.votar(partes[1], corpo.campo, corpo.opcao)),
  'POST registros/:id/reiniciar': ({ p, u, partes }) => { pagina(u, 'fluxos'); return gravar(p, u, partes[1], async w => { const r = await w.reiniciar(partes[1]); await w.auditar('reiniciar workflow', p.codigo(r)); }); },
  'DELETE anexos/:id': async ({ p, u, partes }) => {
    const id = await p.trabalhar(u, async w => {
      const a = await w.t.um('SELECT id,registro,campo,nome FROM anexos WHERE id=$1', [partes[1]]); if (!a) throw new Erro('Anexo não encontrado', 404);
      const r = await w.pegar(a.registro, { travar: true }); if (!p.edita(u, r) || !p.editaCampo(u, p.app(r.app).por.get(a.campo))) throw new Erro('Você não pode excluir este anexo', 403);
      await w.t.q('DELETE FROM anexos WHERE id=$1', [a.id]); await w.auditar('excluir anexo', p.codigo(r), a.nome);
      await w.salvar(null, r.id, { [a.campo]: arr(r.v[a.campo]).filter(x => x.id !== a.id) }, { interno: true, exigir: false }); return r.id;
    });
    return vistaDepois(p, u, id);
  },

  'GET tarefas': async ({ p, u }) => {
    const w = p.ler(u), comigo = [], fila = [], FINAIS = ['concluida', 'nao_aplicavel', 'encerrada', 'fechado', 'invalido', 'risco_aceito'];
    for (const a of p.apps.values()) {
      const pessoas = a.campos.filter(c => c.tipo === 'usuarios' && ['responsavel', 'responsavel_n2', 'lider', 'perito', 'fila'].includes(c.id)), st = a.por.get('status');
      if (a.tipo === 'subformulario' || !p.pode(u, a.id, 'R') || !pessoas.length || !st) continue;
      const base = { app: a.id, colunas: [a.chave, 'status', ...['prioridade', 'prazo', 'prazo_anpd'].filter(k => a.por.has(k) && p.leCampo(u, a.por.get(k)))], ordem: a.por.get('prazo') ? [{ campo: 'prazo' }] : [] }, fim = { campo: 'status', op: 'diferente', valor: st.opcoes.map(o => o.id).filter(x => FINAIS.includes(x)) };
      /* Etapas em que o meu grupo pode agir, com os grupos que dividem cada uma. */
      const nos = new Map(!a.fluxo?.ativo ? [] : a.fluxo.nos.filter(n => n.tipo === 'acao').map(n => [n.id, new Set(a.fluxo.transicoes.filter(x => x.de === n.id).flatMap(x => x.grupos || []))]).filter(([, gs]) => [...gs].some(g => u.grupos.has(g))));
      const item = l => { const c = k => l.celulas[base.colunas.indexOf(k)], s = c('status').v?.[0]; return { id: l.id, codigo: l.codigo, titulo: c(a.chave).t || l.codigo, app: a.id, aplicacao: a.singular, status: c('status').t, cor: st.opcoes.find(o => o.id === s)?.cor, prazo: c('prazo')?.v || c('prazo_anpd')?.v || null, prioridade: c('prioridade')?.t || '' }; };
      const eu = `u:${u.id}`, minhas = (await executar(w, { ...base, filtros: [fim, ...pessoas.map(c => ({ campo: c.id, op: 'igual', valor: [eu] }))], logica: `1 E (${pessoas.map((_, i) => i + 2).join(' OU ')})` }, { tamanho: 100, total: false })).linhas;
      comigo.push(...minhas.map(item));
      const principal = a.por.get('responsavel') || pessoas[0], filaC = a.por.get('fila');
      if (filaC || nos.size) {
        /* Está na fila se ninguém de um grupo que age nesta etapa já responde por ele. O responsável do N1 não tira o incidente da fila do N2. */
        const doGrupo = (v, gs) => pessoas.some(c => c.id !== 'fila' && arr(v[c.id]).some(x => x.startsWith('u:') && p.usuarios.get(+x.slice(2))?.grupos.some(g => gs.has(g))));
        const ids = filaC ? null : (await w.t.q("SELECT id,dados,fluxo->>'no' no FROM registros WHERE app=$1 AND fluxo->>'estado'='andamento' AND fluxo->>'no'=ANY($2) ORDER BY id LIMIT 5000", [a.id, [...nos.keys()]])).filter(r => !doGrupo(r.dados, nos.get(r.no))).map(r => r.id);
        const fs = [fim, ...(filaC ? [{ campo: principal.id, op: 'vazio' }, { campo: 'fila', op: 'usuarioAtual' }] : [])], ls = ids && !ids.length ? [] : (await executar(w, { ...base, filtros: fs, ...(ids ? { ids } : {}) }, { tamanho: 200, total: false })).linhas;
        fila.push(...ls.filter(l => !minhas.some(m => m.id === l.id)).map(item));
      }
    }
    const ord = (a, b) => (a.prazo || '9').localeCompare(b.prazo || '9'); return { comigo: comigo.sort(ord), fila: fila.sort(ord).slice(0, 300) };
  },
  'GET avisos': async ({ p, u }) => ({ lista: await p.banco.q('SELECT id,quando,assunto,corpo,registro,lido FROM avisos WHERE usuario=$1 ORDER BY quando DESC,id DESC LIMIT 200', [u.id]), naoLidos: await naoLidos(p, u) }),
  'GET pulso': async ({ p, u }) => ({ naoLidos: await naoLidos(p, u), versaoMeta: p.versoes.meta }),
  'POST avisos': async ({ p, u, corpo }) => { await (corpo.id ? p.banco.q('UPDATE avisos SET lido=true WHERE id=$1 AND usuario=$2', [corpo.id, u.id]) : p.banco.q('UPDATE avisos SET lido=true WHERE usuario=$1 AND NOT lido', [u.id])); return { naoLidos: await naoLidos(p, u) }; },

  'PUT relatorios': async ({ p, u, corpo }) => {
    const d = so(corpo, ['id', 'app', 'nome', 'descricao', 'colunas', 'filtros', 'logica', 'ordem', 'agrupar', 'estatistica', 'exibicao', 'unidade', 'cor', 'dataEm', 'base', 'pontos', 'texto', 'escopo', 'grupos']);
    if (!d.nome?.trim()) throw new Erro('Dê um nome ao relatório'); if (!['pessoal', 'compartilhado', 'global'].includes(d.escopo)) d.escopo = 'pessoal';
    const antes = d.id && p.objeto('relatorio', d.id), gere = u.admin || u.paginas.has('relatorios');
    if (antes && antes.dono !== u.id && !gere) throw new Erro('Só o dono altera este relatório', 403); if (d.escopo === 'global' && !gere) throw new Erro('Seu papel não permite relatório global', 403);
    if (d.escopo === 'compartilhado' && !d.grupos?.length) throw new Erro('Escolha os grupos que vão ver o relatório');
    await executar(p.ler(u), d, { tamanho: 1 });
    const id = antes?.id || novoId(); await p.mudarMeta(t => p.gravarObjeto(t, 'relatorio', { ...d, id, dono: antes ? antes.dono : u.id })); return { id, relatorios: relatorios(p, u) };
  },
  'DELETE relatorios/:id': async ({ p, u, partes }) => { const r = relatorio(p, u, partes[1]); if (r.dono !== u.id && !u.admin && !u.paginas.has('relatorios')) throw new Erro('Só o dono exclui este relatório', 403); await p.mudarMeta(t => p.apagarObjeto(t, 'relatorio', r.id)); return relatorios(p, u); },
  'PUT assinaturas': async ({ p, u, corpo }) => { relatorio(p, u, corpo.relatorio); const id = `${u.id}-${corpo.relatorio}`; if (corpo.frequencia && !p.usuarios.get(u.id).email) throw new Erro('Seu cadastro não tem e-mail'); await p.mudarMeta(t => (corpo.frequencia ? p.gravarObjeto(t, 'assinatura', { id, dono: u.id, relatorio: corpo.relatorio, frequencia: corpo.frequencia === 'semanal' ? 'semanal' : 'diaria' }) : p.apagarObjeto(t, 'assinatura', id))); return p.listar('assinatura').filter(a => a.dono === u.id); },
  'PUT paineis': async ({ p, u, corpo }) => {
    const antes = corpo.id && p.objeto('painel', corpo.id); if (!corpo.nome?.trim()) throw new Erro('Dê um nome ao painel');
    if (antes && antes.dono !== u.id && !(!antes.dono && (u.admin || u.paginas.has('paineis')))) throw new Erro('Só o dono altera este painel', 403);
    const widgets = arr(corpo.widgets).slice(0, 40).map(w => { if (!['relatorio', 'links', 'divisor', 'texto'].includes(w.tipo)) throw new Erro('Tipo de widget desconhecido'); for (const i of arr(w.itens)) if (!/^(#\/|https?:\/\/)/.test(i.para)) throw new Erro('Um link precisa começar com https:// ou #/'); return { ...so(w, ['tipo', 'relatorio', 'nome', 'texto', 'itens']), largura: Math.min(12, Math.max(3, +w.largura || 6)) }; });
    const d = { id: antes?.id || novoId(), nome: corpo.nome.trim().slice(0, 120), widgets, grupos: antes?.grupos || [], dono: antes ? antes.dono : u.id }; await p.mudarMeta(t => p.gravarObjeto(t, 'painel', d)); return d;
  },
  'DELETE paineis/:id': async ({ p, u, partes }) => { const x = p.objeto('painel', partes[1]); if (!x || (x.dono !== u.id && !(u.admin && !x.dono))) throw new Erro('Painel não encontrado', 404); await p.mudarMeta(t => p.apagarObjeto(t, 'painel', x.id)); return { ok: true }; },

  /* ---------- administração ---------- */
  'PUT admin/apps': async ({ p, u, corpo }) => {
    soAdmin(u); const antes = p.apps.get(corpo.id);
    if (antes && corpo.versaoMeta && corpo.versaoMeta !== p.versoes.meta) throw new Erro('A configuração mudou enquanto você editava. Recarregue a página.', 409);
    const { versaoMeta, ...meta } = corpo;
    if (antes) for (const c of antes.campos) { const n = arr(meta.campos).find(x => x.id === c.id); if (n && n.tipo !== c.tipo && await p.banco.um(`SELECT 1 FROM registros WHERE app=$1 AND dados ? $2 LIMIT 1`, [antes.id, c.id])) throw new Erro(`${c.nome} já tem dados: crie outro campo em vez de mudar o tipo`); if (n && c.multiplo && !n.multiplo && await p.banco.um('SELECT 1 FROM registros WHERE app=$1 AND jsonb_typeof(dados->$2)=\'array\' AND jsonb_array_length(dados->$2)>1 LIMIT 1', [antes.id, c.id])) throw new Erro(`${c.nome} tem registros com mais de um valor: não dá para passar a aceitar só um`); }
    await p.mudarMeta(async t => { const g = await p.gravarApp(t, meta); await auditar(p, t, u, antes ? 'alterar aplicação' : 'criar aplicação', g.nome); });
    return { app: metaPara(p, u, p.app(corpo.id)), versaoMeta: p.versoes.meta };
  },
  'DELETE admin/apps/:id': async ({ p, u, partes }) => {
    soAdmin(u); const a = p.app(partes[2]); if (await p.banco.um('SELECT 1 FROM registros WHERE app=$1 LIMIT 1', [a.id])) throw new Erro('A aplicação ainda tem registros. Exclua os registros antes.');
    const usa = [...p.apps.values()].filter(x => x.id !== a.id && x.campos.some(c => [c.alvo, c.app, c.sub].includes(a.id))); if (usa.length) throw new Erro(`Ainda é citada por: ${usa.map(x => x.nome).join(', ')}`);
    await p.mudarMeta(async t => { await t.q('DELETE FROM apps WHERE id=$1', [a.id]); await p.mudou(t); await auditar(p, t, u, 'excluir aplicação', a.nome); }); return { ok: true };
  },
  'POST admin/formula': async ({ p, u, corpo }) => {
    soAdmin(u); let arv; try { arv = analisar(corpo.formula || ''); } catch (e) { throw new Erro(e.message); }
    const a = p.app(corpo.app); for (const x of camposUsados(arv)) if (!a.porNome.has(x.nome.toLowerCase())) throw new Erro(`Não existe o campo [${x.nome}]`);
    return { funcoes: NOMES_FUNCOES };
  },
  'GET admin/funcoes': ({ u }) => { soAdmin(u); return NOMES_FUNCOES; },
  'POST admin/fluxo': ({ u, corpo }) => { soAdmin(u); return { erros: validarFluxo(corpo) }; },
  'GET admin/perguntas': async ({ p, u }) => { soAdmin(u); return (await p.banco.q("SELECT id,dados FROM registros WHERE app='bib_perguntas' ORDER BY id LIMIT 500")).map(r => ({ id: r.id, nome: r.dados.enunciado, opcoes: String(r.dados.respostas || '').split('\n').map(l => l.split('=')).filter(x => x[0].trim()).map(([n, w]) => ({ nome: n.trim(), peso: Number(w) || 0 })) })); },
  'GET admin/acesso': async ({ p, u }) => { soAdmin(u); return { usuarios: await p.banco.q('SELECT id,login,nome,email,ativo,grupos,ultimo,(senha IS NULL) externo,(scim IS NOT DISTINCT FROM \'ativo\') scim,(totp IS NOT NULL) mfa,coalesce(bloqueado_ate>now(),false) bloqueado FROM usuarios ORDER BY nome'), grupos: p.listar('grupo'), papeis: p.listar('papel'), parametros: parametros(p) }; },
  'PUT admin/usuarios': async ({ p, u, acesso, corpo }) => {
    soAdmin(u); const grupos = arr(corpo.grupos).filter(g => p.objeto('grupo', g)); let { id } = corpo;
    if (id === u.id && (!grupos.includes('administradores') || corpo.ativo === false)) throw new Erro('Você não pode tirar o próprio acesso de administrador');
    const senha = !id || corpo.novaSenha ? aleatorio(12) : undefined;
    if (!id) id = await acesso.criarUsuario({ ...so(corpo, ['login', 'nome', 'email']), grupos, senha, trocar: true });
    else {
      if (!p.usuarios.has(id)) throw new Erro('Usuário não encontrado', 404); if (senha && !(await p.banco.um('SELECT senha FROM usuarios WHERE id=$1', [id])).senha) throw new Erro('A senha desta pessoa é a da organização. Troque por lá.'); if (!corpo.nome?.trim()) throw new Erro('Informe o nome'); if (corpo.email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(corpo.email)) throw new Erro('E-mail inválido');
      const h = senha ? await cifrar(senha) : null;
      await p.banco.transacao(async t => { await t.q(`UPDATE usuarios SET nome=$2,email=$3,ativo=$4,grupos=$5,bloqueado_ate=NULL,falhas=0,senha=coalesce($6,senha),trocar=trocar OR $6 IS NOT NULL${corpo.tirarMfa ? ',totp=NULL,recuperacao=NULL' : ''} WHERE id=$1`, [id, corpo.nome.trim(), corpo.email || null, corpo.ativo !== false, grupos, h]); if (senha || corpo.ativo === false || corpo.tirarMfa) await t.q('DELETE FROM sessoes WHERE usuario=$1', [id]); if (corpo.ativo === false) await t.q('DELETE FROM tokens WHERE usuario=$1', [id]); });
      await p.mudou(p.banco, 'pessoas');
    }
    await p.trabalhar(u, w => w.auditar(corpo.id ? 'alterar usuário' : 'criar usuário', p.usuarios.get(id).login, `grupos: ${grupos.join(', ')}${senha ? '; senha provisória' : ''}${corpo.tirarMfa ? '; removeu o segundo fator' : ''}`)); return { id, senha };
  },
  'PUT admin/grupos': async ({ p, u, corpo }) => { soAdmin(u); if (!corpo.nome?.trim()) throw new Erro('Dê um nome ao grupo'); await p.mudarMeta(async t => { await p.gravarObjeto(t, 'grupo', { ...(corpo.id && p.objeto('grupo', corpo.id)), id: corpo.id || novoId(), nome: corpo.nome.trim(), diretorio: [...new Set((Array.isArray(corpo.diretorio) ? corpo.diretorio : String(corpo.diretorio || '').split(/[\n;]/)).map(x => String(x).trim()).filter(Boolean))].slice(0, 100) }); await auditar(p, t, u, 'gravar grupo', corpo.nome); }); return { ok: true }; },
  'PUT admin/papeis': async ({ p, u, corpo }) => {
    soAdmin(u); if (corpo.id === 'administrador') throw new Erro('O papel de administrador não pode ser alterado'); if (!corpo.nome?.trim()) throw new Erro('Dê um nome ao papel');
    const acessos = Object.fromEntries(Object.entries(corpo.acessos || {}).filter(([k]) => p.apps.has(k)).map(([k, d]) => [k, [...'CRUD'].filter(x => String(d).includes(x)).join('')]).filter(([, d]) => d));
    await p.mudarMeta(async t => { await p.gravarObjeto(t, 'papel', { id: corpo.id || novoId(), nome: corpo.nome.trim(), descricao: corpo.descricao || '', grupos: arr(corpo.grupos), acessos, paginas: arr(corpo.paginas) }); await auditar(p, t, u, 'gravar papel', corpo.nome); }); return { ok: true };
  },
  'DELETE admin/papeis/:id': async ({ p, u, partes }) => { soAdmin(u); if (partes[2] === 'administrador') throw new Erro('O papel de administrador não pode ser excluído'); await p.mudarMeta(async t => { await p.apagarObjeto(t, 'papel', partes[2]); await auditar(p, t, u, 'excluir papel', partes[2]); }); return { ok: true }; },
  'PUT admin/parametros': async ({ p, u, corpo }) => {
    soAdmin(u); const n = { id: 'seguranca', exigirMfa: !!corpo.exigirMfa };
    for (const [k, [a, b]] of Object.entries({ minimoSenha: [12, 64], tentativas: [3, 20], bloqueioMin: [1, 1440], sessaoMin: [5, 480], sessaoMaxHoras: [1, 24] })) { n[k] = Number(corpo[k]); if (!Number.isInteger(n[k]) || n[k] < a || n[k] > b) throw new Erro('Há um parâmetro fora do intervalo permitido', 400, { [k]: `de ${a} a ${b}` }); }
    if (n.exigirMfa && (process.env.CHAVE_SEGREDOS || '').length < 32) throw new Erro('Para exigir o segundo fator, defina antes a variável CHAVE_SEGREDOS no servidor');
    await p.mudarMeta(async t => { await p.gravarObjeto(t, 'parametros', n); await auditar(p, t, u, 'alterar parâmetros de segurança', '', JSON.stringify(n)); }); return n;
  },
  'GET admin/feeds': async ({ p, u }) => { pagina(u, 'feeds'); const ex = await p.banco.q('SELECT * FROM (SELECT *, row_number() OVER (PARTITION BY feed ORDER BY id DESC) k FROM execucoes) x WHERE k<=10 ORDER BY id DESC'); return p.listar('feed').map(({ token, cabecalhos, segredo, conexao, ...f }) => ({ ...f, temToken: !!token, temSegredo: !!segredo, ...(u.admin && conexao ? { conexao } : {}), ...(u.admin && cabecalhos ? { nomesCabecalhos: Object.keys(cabecalhos) } : {}), execucoes: ex.filter(e => e.feed === f.id) })); },
  'PUT admin/feeds': async ({ p, u, corpo }) => {
    soAdmin(u); const antes = corpo.id && p.objeto('feed', corpo.id), { execucoes, temToken, temSegredo, nomesCabecalhos, token, segredo: _, segredoNovo, ...f } = corpo; let segredo;
    if (!f.nome?.trim() || !['http', 'rss', 'arquivo', 'webhook', 'copia', ...DE_FORA].includes(f.tipo)) throw new Erro('Informe nome e tipo do feed');
    if (f.tipo !== 'copia') { const a = p.app(f.alvo); if (!arr(f.mapa).length) throw new Erro('Mapeie ao menos um campo'); for (const m of f.mapa) if (!a.por.has(m.para)) throw new Erro(`Campo de destino desconhecido: ${m.para}`); for (const k of arr(f.chave)) if (!a.por.has(k)) throw new Erro(`Campo-chave desconhecido: ${k}`); }
    if (['http', 'rss'].includes(f.tipo) && !/^https?:\/\//.test(f.url || '')) throw new Erro('Informe um endereço http ou https');
    if (DE_FORA.includes(f.tipo)) {
      if (!arr(f.chave).length || arr(f.chave).some(k => !f.mapa.some(m => m.para === k))) throw new Erro('Escolha o campo que identifica o registro e ponha ele no mapa: é o que evita duplicar'); f.conexao = validar(f);
      segredo = segredoDoFeed(antes, f, segredoNovo);
    } else delete f.conexao;
    await p.mudarMeta(async t => { await p.gravarObjeto(t, 'feed', { ...f, segredo, id: f.id || novoId(), token: antes?.token, cabecalhos: f.cabecalhos || antes?.cabecalhos }); await auditar(p, t, u, 'gravar feed', f.nome); }); return { ok: true };
  },
  'DELETE admin/feeds/:id': async ({ p, u, partes }) => { soAdmin(u); await p.mudarMeta(async t => { await p.apagarObjeto(t, 'feed', partes[2]); await t.q('DELETE FROM feed_estado WHERE feed=$1', [partes[2]]); await auditar(p, t, u, 'excluir feed', partes[2]); }); return { ok: true }; },
  'POST admin/feeds/:id/rodar': async ({ p, feeds, u, partes, corpo }) => { pagina(u, 'feeds'); await p.trabalhar(u, w => w.auditar('rodar feed', partes[2]));
    /* Pode demorar mais que o pedido: vai para a fila e o resultado aparece nas execuções. */
    const f = p.objeto('feed', partes[2]); if (DE_FORA.includes(f?.tipo)) { if (!f.ativo) throw new Erro('Ative o feed antes de rodar'); await p.enfileirar(p.banco, 'feed', { feed: f.id }, `feed:${f.id}`); return { naFila: true }; }
    return feeds.rodar(partes[2], corpo.conteudo); },
  'POST admin/feeds/:id/provar': async ({ p, feeds, u, partes, corpo }) => { soAdmin(u); const antes = p.objeto('feed', partes[2]), { segredoNovo, segredo: _, ...f } = corpo?.tipo ? corpo : antes || {}; if (!DE_FORA.includes(f.tipo)) throw new Erro('Este tipo de feed não tem teste');
    f.conexao = validar(f); f.segredo = segredoDoFeed(antes, f, segredoNovo); await p.trabalhar(u, w => w.auditar('testar feed', f.nome || partes[2], f.tipo === 'js' ? f.conexao.hosts.join(' ') : `${f.conexao.servidor}:${f.conexao.porta}`)); return feeds.provar(f);
  },
  'POST admin/feeds/:id/token': async ({ p, u, partes }) => { soAdmin(u); const f = p.objeto('feed', partes[2]); if (f?.tipo !== 'webhook') throw new Erro('Só feeds de webhook têm token'); const token = aleatorio(); await p.mudarMeta(async t => { await p.gravarObjeto(t, 'feed', { ...f, token: resumo(token) }); await auditar(p, t, u, 'gerar token de feed', f.nome); }); return { token }; },
  'GET admin/fluxos': async ({ p, u }) => {
    pagina(u, 'fluxos'); const r = [];
    for (const a of p.apps.values()) if (a.fluxo?.ativo && p.pode(u, a.id, 'R')) {
      const ls = await p.banco.q(`SELECT CASE WHEN fluxo->>'estado'='andamento' THEN fluxo->>'no' ELSE fluxo->>'estado' END id, count(*) total, (array_agg(jsonb_build_object('id',id,'seq',seq,'desde',fluxo->>'desde','erro',fluxo->>'erro') ORDER BY fluxo->>'desde'))[1:5] registros FROM registros WHERE app=$1 AND fluxo IS NOT NULL AND ($2 OR leitores IS NULL OR leitores && $3::text[]) GROUP BY 1`, [a.id, u.admin, u.identidades]);
      r.push({ app: a.id, nome: a.nome, versao: a.fluxo.versao, nos: ls.map(l => ({ ...l, nome: a.fluxo.nos.find(n => n.id === l.id)?.nome || { concluido: 'Concluídos', erro: 'Com erro' }[l.id] || l.id, registros: l.registros.map(x => ({ ...x, codigo: `${a.prefixo}-${x.seq}` })) })) });
    }
    return r;
  },
  'GET admin/saude': async ({ p, u }) => { soAdmin(u); const [f, m, t, n] = await Promise.all([p.banco.q('SELECT tipo,estado,count(*) total,min(criada) desde FROM fila GROUP BY 1,2 ORDER BY 2,3 DESC'), p.banco.q("SELECT id,tipo,erro,tentativas,criada FROM fila WHERE estado='morta' ORDER BY id DESC LIMIT 50"), p.banco.q('SELECT app,count(*) total FROM registros GROUP BY app ORDER BY 2 DESC'), p.banco.um('SELECT pg_database_size(current_database()) banco,(SELECT count(*) FROM sessoes WHERE vista>now()-interval \'30 minutes\') sessoes')]); return { fila: f, mortas: m, registros: t.map(x => ({ nome: p.apps.get(x.app)?.nome || x.app, total: x.total })), ...n }; },
  'POST admin/saude': async ({ p, u, corpo }) => { soAdmin(u); await p.banco.q(corpo.descartar ? "DELETE FROM fila WHERE id=$1 AND estado='morta'" : "UPDATE fila SET estado='pendente',tentativas=0,rodar_em=now() WHERE id=$1 AND estado='morta'", [Number(corpo.id) || 0]); await p.trabalhar(u, w => w.auditar(corpo.descartar ? 'descartar tarefa' : 'repetir tarefa', corpo.id)); return { ok: true }; },
  'GET admin/auditoria': async ({ p, u, url }) => { pagina(u, 'auditoria'); const ate = Number(url.searchParams.get('ate')) || 9e15, ls = await p.banco.q('SELECT id,quando,usuario,acao,alvo,detalhe FROM auditoria WHERE id<$1 ORDER BY id DESC LIMIT 200', [ate]); return { ...(url.searchParams.has('conferir') ? { conferencia: await conferirAuditoria(p.banco) } : {}), linhas: ls.map(l => ({ ...l, usuario: l.usuario ? p.pessoa(`u:${l.usuario}`) : '' })) }; },
  'GET admin/pacote': async ({ p, u }) => { soAdmin(u); await p.trabalhar(u, w => w.auditar('exportar pacote')); const mods = []; for (const m of p.listar('modelo')) mods.push({ ...m, arquivo: (await arquivoDe(p.banco, m)).toString('base64') }); return { formato: 'panthera-secops', versao: 1, modelo: mods, apps: [...p.apps.values()].map(a => Plataforma.limpo(a)), ...Object.fromEntries(['relatorio', 'painel', 'espaco', 'feed'].map(t => [t, p.listar(t).filter(o => !o.dono).map(({ token, cabecalhos, segredo, ...o }) => o)])) }; },
  'POST admin/pacote': async ({ p, u, corpo }) => {
    soAdmin(u); if (corpo.formato !== 'panthera-secops' || !Array.isArray(corpo.apps)) throw new Erro('Este arquivo não é um pacote do Panthera SecOps');
    const juntas = new Map([...p.apps, ...corpo.apps.map(a => [a.id, a])]), erros = corpo.apps.flatMap(a => p.validarApp(a, juntas).map(e => `${a.nome}: ${e}`)), ord = o => JSON.stringify(o, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
    const plano = corpo.apps.map(a => { const x = p.apps.get(a.id); return { nome: a.nome, situacao: !x ? 'nova' : ord(Plataforma.limpo(x)) === ord(a) ? 'igual' : 'muda' }; }); const mods = arr(corpo.modelo).map(({ arquivo, dono, ...m }) => { const dados = Buffer.from(String(arquivo || ''), 'base64'); try { if (!/^[\w-]{1,60}$/.test(m.id || '') || !m.nome || !juntas.has(m.app)) throw new Erro('dados incompletos'); abrirModelo(dados); } catch (e) { if (!e.codigo) throw e; erros.push(`Modelo ${m.nome}: ${e.message}`); } return { dados, m: { ...m, sha256: createHash('sha256').update(dados).digest('hex'), tamanho: dados.length } }; });
    if (corpo.simular || erros.length) return { erros, plano };
    await p.mudarMeta(async t => { for (const a of corpo.apps) if (!p.apps.has(a.id)) await t.q('INSERT INTO apps(id,meta) VALUES($1,$2)', [a.id, a]); await p.mudou(t); for (const a of corpo.apps) if (plano.find(x => x.nome === a.nome).situacao !== 'igual') await p.gravarApp(t, a); for (const k of ['relatorio', 'painel', 'espaco', 'feed']) for (const o of arr(corpo[k])) { const v = p.objeto(k, o.id); await p.gravarObjeto(t, k, { ...o, dono: null, ...(k === 'feed' ? { token: v?.token, cabecalhos: v?.cabecalhos, segredo: v?.tipo === o.tipo && mesmoDestino(v.conexao, o.conexao) ? v.segredo : undefined } : {}) }); } for (const x of mods) await gravarModelo(p, t, x.m, x.dados); await auditar(p, t, u, 'instalar pacote', `${corpo.apps.length} aplicações`); });
    return { erros, plano, instalado: true };
  },
};
const auditar = (p, t, u, ...a) => new Trabalho(p, t, u, Date.now()).auditar(...a);
const TABELA = Object.entries(ROTAS).map(([k, f]) => { const [m, c] = k.split(' '); return { m, f, nome: k, re: new RegExp(`^${c.replace(/:[a-z]+/g, '[\\w.-]+')}$`) }; });
export const achar = (m, c) => TABELA.find(r => r.m === m && r.re.test(c));

const IMAGENS = [['image/png', '89504e47'], ['image/jpeg', 'ffd8ff'], ['image/gif', '47494638'], ['image/webp', '52494646']];
export async function anexar(p, u, regId, campo, nome, dados) {
  if (!dados.length) throw new Erro('O arquivo está vazio');
  nome = String(nome || 'arquivo').replace(/[\\/\x00-\x1f"<>|:*?]/g, '_').slice(0, 180);
  const tipo = IMAGENS.find(([, h]) => dados.toString('hex', 0, 4).startsWith(h))?.[0] || 'application/octet-stream', a = { id: aleatorio(16), nome, tamanho: dados.length, sha256: createHash('sha256').update(dados).digest('hex'), tipo };
  await p.trabalhar(u, async w => {
    const r = await w.pegar(regId, { travar: true }), c = p.app(r.app).por.get(campo); if (!p.edita(u, r) || !['anexo', 'imagem'].includes(c?.tipo) || !p.editaCampo(u, c)) throw new Erro('Você não pode anexar aqui', 403);
    if (c.tipo === 'imagem' && tipo === 'application/octet-stream') throw new Erro('Envie PNG, JPEG, GIF ou WebP'); if (arr(r.v[campo]).length >= 100) throw new Erro('Este campo já tem 100 arquivos');
    await w.t.q('INSERT INTO anexos VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)', [a.id, r.id, campo, nome, tipo, a.tamanho, a.sha256, w.hora(), u.id, dados]); await w.auditar('anexar', p.codigo(r), `${nome} ${a.sha256}`);
    await w.salvar(null, r.id, { [campo]: [...arr(r.v[campo]), a] }, { interno: true, exigir: false });
  });
  return vistaDepois(p, u, regId);
}
export async function baixar(p, u, id) {
  const w = p.ler(u), a = await w.t.um('SELECT * FROM anexos WHERE id=$1', [id]); if (!a) throw new Erro('Anexo não encontrado', 404);
  const r = await w.pegar(a.registro); if (!p.leCampo(u, p.app(r.app).por.get(a.campo))) throw new Erro('Anexo não encontrado', 404); return a;
}
