/* Metadados, acesso e textos. Não guarda registros: cada nó só tem em memória o que é igual para todos,
   e confere a versão no banco a cada pedido. Assim qualquer nó atende qualquer pessoa. */
import { avaliar, vazio } from './comum/condicoes.js';
import { analisar, camposUsados, usaAgora } from './formula.js';
import { validarFluxo } from './fluxo.js';
import { Trabalho } from './trabalho.js';
import { Erro, arr } from './base.js';

export { Erro, arr };
/* Tipo do campo -> número usado na API compatível. */
export const TIPOS = {
  texto: 1, numero: 2, data: 3, lista: 4, codigo: 6, links: 7, usuarios: 8, ref: 9, anexo: 11, imagem: 12, cast: 14, matriz: 16,
  permissao: 8, ip: 19, estado: 20, publicado: 21, atualizado: 22, relacionados: 23, subform: 24, historico: 25, votacao: 30, criador: 8,
};
export const DE_SISTEMA = ['codigo', 'estado', 'publicado', 'atualizado', 'historico', 'criador'];
const DATAS = ['data', 'publicado', 'atualizado'];

export class Plataforma {
  constructor(banco, { agora = () => Date.now() } = {}) { this.banco = banco; this.agora = agora; this.apps = new Map(); this.objetos = {}; this.usuarios = new Map(); this.versoes = {}; this.fichas = new Map(); this.enviados = 0; }

  /* ---------- metadados em memória, com versão no banco ---------- */
  async atualizar(t = this.banco) {
    const v = Object.fromEntries((await t.q("SELECT chave,valor FROM config WHERE chave IN ('v:meta','v:pessoas')")).map(l => [l.chave, l.valor]));
    if (v['v:meta'] !== this.versoes.meta) {
      const apps = new Map(), objetos = {};
      for (const l of await t.q('SELECT meta FROM apps ORDER BY ordem')) this.montar(l.meta, apps);
      for (const l of await t.q('SELECT tipo,id,dono,dados FROM objetos ORDER BY ordem')) (objetos[l.tipo] ??= new Map()).set(l.id, { ...l.dados, id: l.id, dono: l.dono });
      this.apps = apps; this.objetos = objetos; this.versoes.meta = v['v:meta']; this.fichas = new Map(); this.usos = null;
    }
    if (v['v:pessoas'] !== this.versoes.pessoas) {
      this.usuarios = new Map((await t.q('SELECT id,login,nome,email,ativo,grupos FROM usuarios')).map(u => [u.id, u]));
      this.versoes.pessoas = v['v:pessoas']; this.fichas = new Map();
    }
  }
  async mudou(t, qual = 'meta') { await t.q('UPDATE config SET valor=(valor::bigint+1)::text WHERE chave=$1', [`v:${qual}`]); await this.atualizar(t); }
  montar(app, em = this.apps) {
    app.por = new Map(app.campos.map(c => [c.id, c])); app.porNome = new Map(app.campos.map(c => [c.nome.toLowerCase(), c]));
    for (const c of app.campos) if (c.formula) c.arvore = analisar(c.formula);
    app.relogio = app.campos.some(c => usaAgora(c.formula) || c.metrica);
    /* Campos que as regras leem e que não estão no próprio registro. */
    const regras = [...(app.eventos || []).map(e => e.regra), ...(app.avisos || []).map(a => a.regra), ...(app.fluxo?.transicoes || []).map(x => x.regra)];
    app.extras = [...new Set(regras.flatMap(r => (r?.condicoes || []).map(k => k.campo)))].filter(k => k.includes('.') || app.por.get(k)?.tipo === 'relacionados');
    em.set(app.id, app);
    return app;
  }
  app(id) { const a = this.apps.get(id); if (!a) throw new Erro('Aplicação não encontrada', 404); return a; }
  static limpo(app) { const { por, porNome, relogio, extras, ...r } = app; return { ...r, campos: app.campos.map(({ arvore, ...c }) => c) }; }
  objeto(tipo, id) { return this.objetos[tipo]?.get(id); }
  listar(tipo) { return [...(this.objetos[tipo]?.values() || [])]; }
  /* Quem usa os campos de cada aplicação em REF(): serve para saber quem recalcular. */
  dependentes(app) {
    if (!this.usos) {
      this.usos = new Map();
      const poe = (a, x) => (this.usos.get(a) || this.usos.set(a, []).get(a)).push(x);
      for (const [id, a] of this.apps) {
        for (const c of a.campos) if (c.arvore) for (const us of camposUsados(c.arvore)) {
          const f = a.porNome.get(us.nome.toLowerCase());
          if (f?.tipo === 'ref') poe(f.alvo, { app: id, campo: f.id, lado: 'ref' });
          if (f?.tipo === 'relacionados') poe(f.app, { app: id, campo: f.campo, lado: 'rel' });
        }
        const ch = a.por.get(a.chave); if (ch?.tipo === 'ref') poe(ch.alvo, { app: id, campo: ch.id, lado: 'ref' });
      }
      for (const [k, l] of this.usos) this.usos.set(k, [...new Map(l.map(x => [`${x.app}.${x.campo}.${x.lado}`, x])).values()]);
    }
    return this.usos.get(app) || [];
  }

  /* ---------- construtor ---------- */
  numerar(app) {
    let n = 1000;
    for (const a of [...this.apps.values(), app]) { n = Math.max(n, a.num || 0); for (const c of a.campos) { n = Math.max(n, c.num || 0); for (const o of c.opcoes || []) n = Math.max(n, o.num || 0); } }
    app.num ||= ++n;
    for (const c of app.campos) { c.num ||= ++n; for (const o of c.opcoes || []) o.num ||= ++n; }
  }
  validarApp(app, apps = this.apps) {
    const e = [], ids = new Set(), campos = app.campos || [];
    if (!/^[a-z][a-z0-9_]{1,40}$/.test(app.id || '')) e.push('Identificador da aplicação: use letras minúsculas, números e _.');
    if (!app.nome?.trim()) e.push('A aplicação precisa de nome.');
    if (!/^[A-Z][A-Z0-9]{1,5}$/.test(app.prefixo || '')) e.push('O prefixo precisa ter de 2 a 6 letras maiúsculas.');
    else for (const a of apps.values()) if (a.id !== app.id && a.prefixo === app.prefixo && a.tipo !== 'subformulario') e.push(`O prefixo ${app.prefixo} já é de ${a.nome}.`);
    for (const c of campos) {
      if (!/^[a-z][a-z0-9_]{0,40}$/.test(c.id || '') || ['constructor', 'prototype'].includes(c.id)) e.push(`Identificador de campo inválido: ${c.id}`);
      if (ids.has(c.id)) e.push(`Campo repetido: ${c.id}`); ids.add(c.id);
      if (!c.nome?.trim() || /[[\]]/.test(c.nome)) e.push(`O campo ${c.id} precisa de um nome sem colchetes.`);
      if (!Object.hasOwn(TIPOS, c.tipo)) e.push(`Tipo desconhecido em ${c.nome}: ${c.tipo}`);
      if (c.tipo === 'ref' && !apps.has(c.alvo) && c.alvo !== app.id) e.push(`${c.nome} aponta para uma aplicação que não existe.`);
      if (c.tipo === 'relacionados') { const f = (c.app === app.id ? app : apps.get(c.app))?.campos.find(x => x.id === c.campo); if (f?.tipo !== 'ref' || f.alvo !== app.id) e.push(`${c.nome}: escolha um campo de referência que aponte para esta aplicação.`); }
      if (c.tipo === 'subform' && apps.get(c.sub)?.tipo !== 'subformulario') e.push(`${c.nome} precisa de um subformulário.`);
      if (['lista', 'votacao', 'cast'].includes(c.tipo) && !c.opcoes?.length) e.push(`${c.nome} precisa de ao menos uma opção.`);
      if (c.opcoes && new Set(c.opcoes.map(o => o.id)).size !== c.opcoes.length) e.push(`${c.nome} tem opções repetidas.`);
      if (c.tipo === 'matriz' && !(c.linhas?.length && c.colunas?.length)) e.push(`${c.nome} precisa de linhas e colunas.`);
      if (c.formula && !['texto', 'numero', 'data', 'lista'].includes(c.tipo)) e.push(`${c.nome}: só texto, número, data e lista podem ser calculados.`);
    }
    const nomes = new Map(campos.map(c => [c.nome?.toLowerCase(), c]));
    if (nomes.size !== campos.length) e.push('Há dois campos com o mesmo nome.');
    for (const c of campos) if (c.formula) try {
      for (const u of camposUsados(analisar(c.formula))) {
        const f = nomes.get(u.nome.toLowerCase());
        if (!f) { e.push(`${c.nome}: não existe o campo [${u.nome}].`); continue; }
        if (!u.remoto) continue;
        const alvo = { ref: f.alvo, relacionados: f.app, subform: f.sub }[f.tipo], a = alvo === app.id ? app : apps.get(alvo), d = a?.campos.find(x => x.nome.toLowerCase() === u.remoto.toLowerCase());
        if (!alvo) e.push(`${c.nome}: [${u.nome}] não liga a outra aplicação.`);
        else if (!d) e.push(`${c.nome}: ${a?.nome || alvo} não tem o campo [${u.remoto}].`);
        else if (['ref', 'relacionados', 'subform'].includes(d.tipo)) e.push(`${c.nome}: REF() lê só um nível de ligação.`);
      }
    } catch (x) { e.push(`${c.nome}: ${x.message}`); }
    if (!ids.has(app.chave)) e.push('Escolha um campo-chave que exista.');
    if (!app.layout?.abas?.length) e.push('O layout precisa de ao menos uma aba.');
    for (const aba of app.layout?.abas || []) for (const s of aba.secoes) for (const x of s.campos) if (!ids.has(x)) e.push(`O layout cita um campo que não existe: ${x}`);
    for (const ev of [...(app.eventos || []), ...(app.avisos || [])]) {
      try { avaliar(ev.regra, () => null, { anterior: () => null }); } catch (x) { e.push(`"${ev.nome}": ${x.message}`); }
      for (const k of ev.regra?.condicoes || []) if (!ids.has(k.campo.split('.')[0])) e.push(`"${ev.nome}" cita um campo que não existe: ${k.campo}`);
    }
    if (app.fluxo?.ativo) e.push(...validarFluxo(app.fluxo));
    return e;
  }
  async gravarApp(t, meta) {
    const app = structuredClone(Plataforma.limpo(meta)), e = this.validarApp(app);
    if (e.length) throw new Erro(e.join(' '));
    const antes = this.apps.get(app.id);
    this.numerar(app);
    if (antes?.fluxo && app.fluxo && JSON.stringify(antes.fluxo.nos) + JSON.stringify(antes.fluxo.transicoes) !== JSON.stringify(app.fluxo.nos) + JSON.stringify(app.fluxo.transicoes)) app.fluxo.versao = (antes.fluxo.versao || 1) + 1;
    await t.q('INSERT INTO apps(id,meta) VALUES($1,$2) ON CONFLICT(id) DO UPDATE SET meta=excluded.meta', [app.id, app]);
    await this.mudou(t);
    /* Fórmula, permissão ou busca podem ter mudado: refaz os registros em segundo plano. */
    if (antes) await this.enfileirar(t, 'reprocessar', { app: app.id, depois: 0 }, `reprocessar:${app.id}`);
    return this.app(app.id);
  }
  async gravarObjeto(t, tipo, o) {
    const { id, dono = null, ...d } = o;
    await t.q('INSERT INTO objetos(tipo,id,dono,dados) VALUES($1,$2,$3,$4) ON CONFLICT(tipo,id) DO UPDATE SET dados=excluded.dados, dono=excluded.dono', [tipo, id, dono, d]);
    await this.mudou(t);
    return o;
  }
  async apagarObjeto(t, tipo, id) { await t.q('DELETE FROM objetos WHERE tipo=$1 AND id=$2', [tipo, id]); await this.mudou(t); }
  /* Se a transação falhar, o que foi lido dela não vale: força reler no próximo pedido. */
  esquecer() { this.versoes = {}; }
  async mudarMeta(fn) { try { return await this.banco.transacao(async t => { await t.q('SELECT pg_advisory_xact_lock(815002)'); await this.atualizar(t); return fn(t); }); } catch (e) { this.esquecer(); await this.atualizar().catch(() => {}); throw e; } }

  /* ---------- pessoas e acesso ---------- */
  static SISTEMA = { id: 0, nome: 'Sistema', admin: true, sistema: true, grupos: new Set(), papeis: [], direitos: {}, paginas: new Set(), identidades: [] };
  /* Ficha de acesso: a soma dos papéis de todos os grupos da pessoa. */
  ficha(uid) {
    if (uid && typeof uid === 'object') return uid;
    let f = this.fichas.get(uid);
    if (f) return f;
    const u = this.usuarios.get(uid);
    if (!u?.ativo) throw new Erro('Usuário não encontrado', 401);
    const grupos = new Set(u.grupos);
    f = { id: u.id, nome: u.nome, login: u.login, grupos, papeis: [], direitos: {}, paginas: new Set(), admin: false };
    for (const p of this.listar('papel')) if ((p.grupos || []).some(g => grupos.has(g))) {
      f.papeis.push(p.id); if (p.id === 'administrador') f.admin = true;
      for (const [a, d] of Object.entries(p.acessos || {})) f.direitos[a] = [...new Set((f.direitos[a] || '') + d)].join('');
      (p.paginas || []).forEach(x => f.paginas.add(x));
    }
    f.identidades = [`u:${u.id}`, ...[...grupos].map(g => `g:${g}`)];
    this.fichas.set(uid, f);
    return f;
  }
  pode(u, app, d) { return u.admin || !!u.direitos[app]?.includes(d) || this.apps.get(app)?.tipo === 'subformulario'; }
  exigir(u, app, d) { if (!this.pode(u, app, d)) throw new Erro(`Seu papel não permite ${{ C: 'criar', R: 'ler', U: 'alterar', D: 'excluir' }[d]} registros nesta aplicação`, 403); }
  /* r pode ser um registro inteiro ou só { app, leitores }. */
  ve(u, r) { return u.admin || (this.pode(u, r.app, 'R') && (!r.leitores || u.identidades.some(i => r.leitores.includes(i)))); }
  edita(u, r) { return u.admin || (this.pode(u, r.app, 'U') && this.ve(u, r) && (!r.editores || u.identidades.some(i => r.editores.includes(i)))); }
  permissaoDe(r) {
    const c = this.app(r.app).campos.find(x => x.tipo === 'permissao');
    if (!c) return { leitores: null, editores: null };
    const editar = new Set((c.edicao || []).map(g => `g:${g}`));
    for (const k of c.daCampos || []) arr(r.v[k]).forEach(x => editar.add(x));
    editar.add(`u:${r.criadoPor}`);
    return { editores: [...editar], leitores: [...new Set([...editar, ...(c.leitura || []).map(g => `g:${g}`)])] };
  }
  /* Campo privado: só os grupos citados leem (ou editam). */
  leCampo(u, c) { return u.admin || !c.privado?.ler || c.privado.ler.some(g => u.grupos.has(g)); }
  editaCampo(u, c) { return u.admin || (this.leCampo(u, c) && (!c.privado?.editar || c.privado.editar.some(g => u.grupos.has(g)))); }
  campoDe(app, caminho) {
    const [a, b] = String(caminho).split('.'), c = app.por.get(a);
    if (!c || !b) return c;
    const alvo = c.tipo === 'ref' ? c.alvo : c.tipo === 'relacionados' ? c.app : null, d = alvo && this.apps.get(alvo)?.por.get(b);
    return d && { ...d, id: caminho, nome: `${c.nome}: ${d.nome}`, via: c, alvoApp: alvo };
  }
  leCaminho(u, app, caminho) { const c = this.campoDe(app, caminho); return !!c && (c.via ? this.leCampo(u, c.via) && this.pode(u, c.alvoApp, 'R') && this.leCampo(u, app === c.alvoApp ? c : this.app(c.alvoApp).por.get(caminho.split('.')[1])) : this.leCampo(u, c)); }

  /* ---------- textos ---------- */
  codigo(r) { return `${this.app(r.app).prefixo}-${r.seq}`; }
  tituloPara(u, r) { const a = this.app(r.app); return r.titulo && this.leCampo(u, a.por.get(a.chave)) ? r.titulo : this.codigo(r); }
  pessoa(x) { const [t, id] = String(x).split(':'); return t === 'g' ? this.objeto('grupo', id)?.nome || 'Grupo removido' : id === '0' ? 'Sistema' : this.usuarios.get(+id)?.nome || 'Usuário removido'; }
  /* titulos: Map de id de registro para título já autorizado. */
  legivel(c, v, { curto = false, titulos } = {}) {
    if (vazio(v)) return '';
    const op = x => c.opcoes.find(o => o.id === x)?.nome || x;
    if (DATAS.includes(c.tipo)) return new Date(v).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', ...(c.semHora ? {} : { timeStyle: 'short' }) });
    switch (c.tipo) {
      case 'lista': return arr(v).map(op).join(', ');
      case 'usuarios': case 'criador': case 'permissao': return arr(v).map(x => this.pessoa(x)).join(', ');
      case 'ref': case 'relacionados': return arr(v).map(i => titulos?.get(i)).filter(Boolean).join(', ');
      case 'numero': return Number(v).toLocaleString('pt-BR', { maximumFractionDigits: c.casas ?? 2 }) + (c.unidade ? (c.unidade === '%' ? '%' : ` ${c.unidade}`) : '');
      case 'links': return arr(v).map(l => l.url).join(' ');
      case 'anexo': case 'imagem': return arr(v).map(a => a.nome).join(', ');
      case 'subform': return `${v.length} ${v.length === 1 ? 'linha' : 'linhas'}`;
      case 'matriz': return Object.entries(v).map(([l, cs]) => `${c.linhas.find(x => x.id === l)?.nome}: ${cs.map(k => c.colunas.find(x => x.id === k)?.nome).join('/')}`).join('; ');
      case 'votacao': case 'cast': return Object.values(v).map(op).join(', ');
      default: { const s = String(v); return curto && s.length > 160 ? s.slice(0, 157) + '…' : s; }
    }
  }

  /* ---------- trabalho ---------- */
  /* Abre uma unidade de trabalho: tudo dentro dela vale junto ou não vale. */
  async trabalhar(quem, fn, { agora } = {}) {
    return this.banco.transacao(async t => { const w = new Trabalho(this, t, this.ficha(quem), agora ?? this.agora()), r = await fn(w); await w.concluir(); return r; });
  }
  /* Só leitura, sem transação. */
  ler(quem) { return new Trabalho(this, this.banco, this.ficha(quem), this.agora()); }
  async enfileirar(t, tipo, dados = {}, chave = null, em = null) {
    await t.q("INSERT INTO fila(tipo,dados,chave,rodar_em) VALUES($1,$2,$3,coalesce($4,now())) ON CONFLICT (chave) WHERE estado='pendente' AND chave IS NOT NULL DO NOTHING", [tipo, dados, chave, em]);
  }
}
