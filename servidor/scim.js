/* SCIM 2.0 (RFC 7643 e 7644): o provedor da organização cria, altera e desliga contas e diz quem está em cada grupo.
   Só enxerga e altera o que ele mesmo criou ou ligou. Conta com senha local e o grupo de administradores ficam fora do alcance. */
import { timingSafeEqual } from 'node:crypto';
import { Erro } from '../motor/base.js';
import { Trabalho } from '../motor/trabalho.js';
import { resumo } from './acesso.js';

const N = 'urn:ietf:params:scim:schemas:core:2.0:', M = 'urn:ietf:params:scim:api:messages:2.0:', EMPRESA = 'urn:ietf:params:scim:schemas:extension:enterprise:2.0:User';
const ruim = (tipo, m, codigo = 400) => Object.assign(new Erro(m, codigo), { scimType: tipo });
const txt = (v, n, max = 200) => { if (v === undefined || v === null || v === '') return undefined; if (typeof v !== 'string' || v.length > max || v.includes('\0')) throw ruim('invalidValue', `Valor inválido em ${n}`); return v; };
const logico = (v, n) => { if (typeof v === 'boolean') return v; if (/^(true|false)$/i.test(v)) return /^true$/i.test(v); throw ruim('invalidValue', `${n} precisa ser true ou false`); };
const objeto = v => v && typeof v === 'object' && !Array.isArray(v);
/* Nomes de atributo não diferenciam maiúsculas. */
const pega = (o, k) => { const n = Object.keys(o).find(x => x.toLowerCase() === k.toLowerCase()); return n === undefined ? undefined : o[n]; };
const semVazio = o => { const r = Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)); return Object.keys(r).length ? r : undefined; };

const PARTES = { name: ['formatted', 'familyName', 'givenName'], emails: ['value', 'type', 'primary'], members: ['value', 'type', 'display', '$ref'] };
const TIPOS = {
  User: { campos: ['userName', 'externalId', 'displayName', 'active', 'name', 'emails'], fixos: ['id', 'meta', 'groups', 'schemas'], obrigatorio: 'userName',
    /* Existem no padrão e muitos provedores mandam por conta própria. São aceitos e não guardados. */
    ignorados: ['nickName', 'profileUrl', 'title', 'userType', 'preferredLanguage', 'locale', 'timezone', 'password', 'phoneNumbers', 'ims', 'photos', 'addresses', 'entitlements', 'roles', 'x509Certificates'] },
  Group: { campos: ['displayName', 'externalId', 'members'], fixos: ['id', 'meta', 'schemas'], obrigatorio: 'displayName', ignorados: [] },
};
const lista = (v, n, max) => { v = v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]; if (v.length > max || v.some(x => !objeto(x))) throw ruim('invalidValue', `Valor inválido em ${n}`); return v; };
function valor(campo, v) {
  if (v === undefined || v === null) return undefined;
  if (campo === 'active') return logico(v, campo);
  if (campo === 'name') { if (!objeto(v)) throw ruim('invalidValue', 'Valor inválido em name'); return semVazio(Object.fromEntries(PARTES.name.map(k => [k, txt(pega(v, k), `name.${k}`)]))); }
  if (campo === 'emails') { let um = false; const r = lista(v, campo, 20).map(x => { const p = pega(x, 'primary'), e = semVazio({ value: txt(pega(x, 'value'), 'emails.value'), type: txt(pega(x, 'type'), 'emails.type', 40), primary: p === undefined || p === null ? undefined : logico(p, 'emails.primary') }); if (e?.primary) { if (um) throw ruim('invalidValue', 'Só um e-mail pode ser o principal'); um = true; } return e; }).filter(Boolean); return r.length ? r : undefined; }
  if (campo === 'members') return [...new Map(lista(v, campo, 50000).map(x => { const id = pega(x, 'value'), t = pega(x, 'type'); if (typeof id !== 'string' || !/^\d{1,15}$/.test(id) || (t && !/^user$/i.test(t))) throw ruim('invalidValue', 'Cada membro precisa ser uma pessoa daqui. Grupo dentro de grupo não é aceito'); return [id, { value: id }]; })).values()];
  return txt(v, campo);
}
export function ler(tipo, corpo) {
  if (!objeto(corpo)) throw ruim('invalidSyntax', 'O pedido precisa ser um objeto'); const d = TIPOS[tipo], r = semVazio(Object.fromEntries(d.campos.map(c => [c, valor(c, pega(corpo, c))]))) || {};
  if (!r[d.obrigatorio]?.trim()) throw ruim('invalidValue', `Informe ${d.obrigatorio}`); return r;
}

/* ---------- filtros: igualdade, combinada com "and" ---------- */
export function filtro(t) {
  const r = []; let s = String(t).trim(); if (s.length > 1000) throw ruim('invalidFilter', 'Filtro grande demais');
  for (;;) {
    const m = /^([A-Za-z$][\w$:.-]*)\s+eq\s+("(?:[^"\\]|\\.)*"|true|false)\s*/i.exec(s); if (!m) throw ruim('invalidFilter', 'Só são aceitos filtros de igualdade (eq), combinados com and');
    let v; try { v = JSON.parse(m[2][0] === '"' ? m[2] : m[2].toLowerCase()); } catch { throw ruim('invalidFilter', 'Filtro inválido'); } r.push([m[1].replace(new RegExp(`^${N}(User|Group):`, 'i'), '').toLowerCase(), v]); s = s.slice(m[0].length);
    if (!s) return r; const e = /^and\s+/i.exec(s); if (!e) throw ruim('invalidFilter', 'Só são aceitos filtros de igualdade (eq), combinados com and'); s = s.slice(e[0].length);
  }
}
const casa = (x, fs) => fs.every(([k, v]) => { const a = pega(x, k); return typeof v === 'boolean' ? !!a === v : typeof a === 'string' && a.toLowerCase() === v.toLowerCase(); });

/* ---------- PATCH ---------- */
function caminho(tipo, p) {
  const d = TIPOS[tipo], limpo = String(p).trim().replace(new RegExp(`^${N}${tipo}:`, 'i'), ''); if (tipo === 'User' && limpo.toLowerCase().startsWith(EMPRESA.toLowerCase())) return null;
  const m = /^([A-Za-z$][\w$-]*)(?:\[(.+)\])?(?:\.([A-Za-z$][\w$-]*))?$/s.exec(limpo); if (!m) throw ruim('invalidPath', 'Caminho inválido');
  const acha = l => l.find(x => x.toLowerCase() === m[1].toLowerCase()); if (acha(d.ignorados)) return null; if (acha(d.fixos)) throw ruim('mutability', `${m[1]} não pode ser alterado`);
  const campo = acha(d.campos), sub = m[3] && PARTES[campo]?.find(x => x.toLowerCase() === m[3].toLowerCase()); if (!campo || (m[3] && !sub) || (m[2] && !['emails', 'members'].includes(campo))) throw ruim('invalidPath', `Caminho desconhecido: ${String(p).slice(0, 80)}`);
  return { campo, sub, fs: m[2] && filtro(m[2]) };
}
export function remendar(tipo, atual, corpo) {
  const ops = objeto(corpo) && pega(corpo, 'Operations'); if (!Array.isArray(ops) || !ops.length || ops.length > 1000) throw ruim('invalidSyntax', 'Informe Operations');
  const r = structuredClone(atual), d = TIPOS[tipo];
  const um = (op, c, v) => {
    if (!c) return; const { campo, sub, fs } = c, varios = campo === 'emails' || campo === 'members';
    if (op === 'remove') {
      if (campo === d.obrigatorio) throw ruim('mutability', `${campo} é obrigatório`); if (campo === 'active') throw ruim('mutability', 'active não pode ficar vazio: mande true ou false');
      /* Alguns provedores mandam em value quem deve sair, em vez de usar filtro. */
      const tira = !fs && campo === 'members' && Array.isArray(v) && v.length ? new Set(valor(campo, v).map(x => x.value)) : null;
      if (tira) r[campo] = (r[campo] || []).filter(x => !tira.has(x.value));
      else if (fs) { const l = r[campo] || []; if (sub) l.filter(x => casa(x, fs)).forEach(x => { delete x[sub]; }); r[campo] = sub ? l : l.filter(x => !casa(x, fs)); } else if (sub && varios) (r[campo] || []).forEach(x => { delete x[sub]; }); else if (sub) { if (r[campo]) delete r[campo][sub]; } else delete r[campo];
      return;
    }
    if (v === undefined) throw ruim('invalidValue', 'Informe value');
    if (fs) {
      const l = r[campo] ||= []; let alvo = l.filter(x => casa(x, fs));
      if (!alvo.length) { if (op === 'replace' || campo === 'members') throw ruim('noTarget', 'Nenhum valor corresponde ao filtro'); const n = Object.fromEntries(fs.map(([k, x]) => [PARTES[campo].find(y => y.toLowerCase() === k), x])); l.push(n); alvo = [n]; }
      for (const x of alvo) if (sub) x[sub] = sub === 'primary' ? logico(v, sub) : txt(v, sub); else { if (!objeto(v)) throw ruim('invalidValue', 'value precisa ser um objeto'); if (op === 'replace') for (const k of Object.keys(x)) delete x[k]; Object.assign(x, valor(campo, [v])?.[0]); }
      if (alvo.some(x => x.primary)) for (const x of l) if (!alvo.includes(x)) delete x.primary;
    } else if (sub && varios) { if (!r[campo]?.length) throw ruim('noTarget', 'Não há valor para alterar'); for (const x of r[campo]) x[sub] = sub === 'primary' ? logico(v, sub) : txt(v, sub); }
    else if (sub) r[campo] = { ...r[campo], [sub]: txt(v, sub) };
    else if (varios && op === 'add') { const n = valor(campo, v) || []; if (campo === 'members') r[campo] = valor(campo, [...(r[campo] || []), ...n]); else { const novo = n.some(x => x.primary), l = (r[campo] || []).filter(x => !n.some(y => y.value === x.value && y.type === x.type)); if (novo) for (const x of l) delete x.primary; r[campo] = [...l, ...n]; } }
    else if (campo === 'name') r.name = op === 'add' ? { ...r.name, ...valor(campo, v) } : { ...r.name, ...valor(campo, v) };
    else r[campo] = valor(campo, v);
  };
  for (const o of ops) {
    if (!objeto(o)) throw ruim('invalidSyntax', 'Operação inválida'); const op = String(pega(o, 'op')).toLowerCase(), p = pega(o, 'path'), v = pega(o, 'value'); if (!['add', 'replace', 'remove'].includes(op)) throw ruim('invalidSyntax', 'Operação desconhecida');
    if (p !== undefined && p !== null && p !== '') um(op, caminho(tipo, p), v);
    else { if (op === 'remove') throw ruim('noTarget', 'Informe path para remover'); if (!objeto(v)) throw ruim('invalidValue', 'value precisa ser um objeto'); for (const [k, x] of Object.entries(v)) if (!d.fixos.some(f => f.toLowerCase() === k.toLowerCase())) um(op, caminho(tipo, k), x); }
  }
  return ler(tipo, r);
}

/* ---------- descrição do serviço ---------- */
const at = (name, description, o = {}) => ({ name, type: 'string', multiValued: false, description, required: false, caseExact: false, mutability: 'readWrite', returned: 'default', uniqueness: 'none', ...o });
const semCaso = ({ caseExact, uniqueness, ...a }) => a, ref = (o = {}) => at('$ref', 'Endereço', { type: 'reference', referenceTypes: ['User'], caseExact: true, ...o });
const ESQUEMAS = [
  { id: `${N}User`, name: 'User', description: 'Pessoa', attributes: [at('userName', 'Nome único da pessoa no provedor', { required: true, uniqueness: 'server' }), at('displayName', 'Nome mostrado'), semCaso(at('active', 'Conta ativa', { type: 'boolean' })),
    semCaso(at('name', 'Partes do nome', { type: 'complex', subAttributes: [at('formatted', 'Nome completo'), at('familyName', 'Sobrenome'), at('givenName', 'Nome')] })),
    semCaso(at('emails', 'E-mails', { type: 'complex', multiValued: true, subAttributes: [at('value', 'E-mail'), at('type', 'Tipo', { canonicalValues: ['work', 'home', 'other'] }), semCaso(at('primary', 'Principal', { type: 'boolean' }))] })),
    semCaso(at('groups', 'Grupos da pessoa', { type: 'complex', multiValued: true, mutability: 'readOnly', subAttributes: [at('value', 'Grupo', { mutability: 'readOnly' }), ref({ referenceTypes: ['Group'], mutability: 'readOnly' }), at('display', 'Nome', { mutability: 'readOnly' })] }))] },
  { id: `${N}Group`, name: 'Group', description: 'Grupo', attributes: [at('displayName', 'Nome do grupo', { required: true, uniqueness: 'server' }), semCaso(at('members', 'Pessoas do grupo', { type: 'complex', multiValued: true, subAttributes: [at('value', 'Pessoa', { mutability: 'immutable' }), ref({ mutability: 'immutable' }), at('type', 'Tipo', { mutability: 'immutable', canonicalValues: ['User'] })] }))] },
];
const RECURSOS = [['User', 'Users', 'Pessoa'], ['Group', 'Groups', 'Grupo']];

export class Scim {
  constructor(p, acesso, env) { this.p = p; this.b = p.banco; this.a = acesso; this.token = resumo(`Bearer ${env.SCIM_TOKEN}`); this.base = env.URL_PUBLICA && `${env.URL_PUBLICA.replace(/\/$/, '')}/scim/v2`; if (env.SCIM_TOKEN.length < 32) throw new Error('SCIM_TOKEN precisa ter ao menos 32 caracteres'); }
  static configurado(env) { return !!env.SCIM_TOKEN; }
  conferir(cab) { if (!timingSafeEqual(Buffer.from(resumo(cab || '')), Buffer.from(this.token))) throw new Erro('Token inválido', 401); }
  static falha(e, codigo, texto) { return { schemas: [`${M}Error`], status: String(codigo), ...(e.scimType ? { scimType: e.scimType } : {}), detail: texto }; }

  async atender(metodo, partes, corpo, busca, base) {
    this.url = this.base || base; const [recurso, id, resto] = partes, so = () => { if (metodo !== 'GET') throw new Erro('Método não permitido', 405); if (busca.get('filter')) throw new Erro('Filtro não é aceito aqui', 403); };
    if (resto) throw new Erro('Não encontrado', 404);
    if (recurso === 'ServiceProviderConfig' && !id) { so(); return { corpo: { schemas: [`${N}ServiceProviderConfig`], patch: { supported: true }, bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 }, filter: { supported: true, maxResults: 200 }, changePassword: { supported: false }, sort: { supported: false }, etag: { supported: false }, authenticationSchemes: [{ type: 'oauthbearertoken', name: 'Token', description: 'Cabeçalho Authorization: Bearer com o SCIM_TOKEN', primary: true }], meta: { resourceType: 'ServiceProviderConfig', location: `${this.url}/ServiceProviderConfig` } } }; }
    if (recurso === 'ResourceTypes' || recurso === 'Schemas') {
      so(); const l = recurso === 'Schemas' ? ESQUEMAS.map(e => ({ schemas: [`${N}Schema`], ...e, meta: { resourceType: 'Schema', location: `${this.url}/Schemas/${e.id}` } })) : RECURSOS.map(([n, c, d]) => ({ schemas: [`${N}ResourceType`], id: n, name: n, description: d, endpoint: `/${c}`, schema: `${N}${n}`, meta: { resourceType: 'ResourceType', location: `${this.url}/ResourceTypes/${n}` } }));
      if (!id) return { corpo: { schemas: [`${M}ListResponse`], totalResults: l.length, startIndex: 1, itemsPerPage: l.length, Resources: l } }; const x = l.find(y => y.id === id); if (!x) throw new Erro('Não encontrado', 404); return { corpo: x };
    }
    if (recurso === '.search' && !id) return { corpo: await this.tudo(this.deCorpo(metodo, corpo)) };
    const t = RECURSOS.find(x => x[1] === recurso)?.[0]; if (!t) throw new Erro(recurso === 'Me' || recurso === 'Bulk' ? 'Não disponível' : 'Não encontrado', recurso === 'Me' || recurso === 'Bulk' ? 501 : 404);
    const f = t === 'User' ? { ver: this.verPessoa, listar: this.pessoas, criar: this.criarPessoa, mudar: this.mudarPessoa, tirar: this.tirarPessoa } : { ver: this.verGrupo, listar: this.grupos, criar: this.criarGrupo, mudar: this.mudarGrupo, tirar: this.tirarGrupo }, corta = x => this.escolher(x, busca);
    /* Busca por POST: para filtro com dado pessoal não ficar no endereço. */
    if (id === '.search') { const q = this.deCorpo(metodo, corpo); return { corpo: await f.listar.call(this, q, x => this.escolher(x, q)) }; }
    if (!id) { if (metodo === 'GET') return { corpo: await f.listar.call(this, busca, corta) }; if (metodo === 'POST') { const x = await f.criar.call(this, ler(t, corpo)); return { codigo: 201, corpo: corta(x), local: x.meta.location }; } throw new Erro('Método não permitido', 405); }
    if (metodo === 'GET') return { corpo: corta(await f.ver.call(this, id, busca)) };
    if (metodo === 'PUT') { const novo = ler(t, corpo); return { corpo: corta(await f.mudar.call(this, id, () => novo)) }; }
    if (metodo === 'PATCH') return { corpo: corta(await f.mudar.call(this, id, atual => remendar(t, atual, corpo))) };
    if (metodo === 'DELETE') { await f.tirar.call(this, id); return { codigo: 204 }; } throw new Erro('Método não permitido', 405);
  }
  deCorpo(metodo, corpo) { if (metodo !== 'POST') throw new Erro('Método não permitido', 405); if (!objeto(corpo)) throw ruim('invalidSyntax', 'O pedido precisa ser um objeto'); const q = new URLSearchParams(); for (const k of ['attributes', 'excludedAttributes', 'filter', 'startIndex', 'count']) { const v = pega(corpo, k); if (v !== undefined && v !== null) q.set(k, String(v)); } return q; }
  /* Pessoas primeiro, grupos depois. Um filtro que só existe em um dos dois não traz nada do outro. */
  async tudo(q) {
    const { de, qtd } = this.pagina(q), corta = x => this.escolher(x, q), Resources = [], erros = []; let total = 0; if (q.get('filter')) filtro(q.get('filter'));
    for (const listar of [this.pessoas, this.grupos]) { const p = new URLSearchParams(q), pula = Math.max(0, de - 1 - total); p.set('startIndex', pula + 1); p.set('count', qtd - Resources.length); try { const r = await listar.call(this, p, corta); total += r.totalResults; Resources.push(...r.Resources); } catch (e) { if (e.scimType !== 'invalidFilter') throw e; erros.push(e); } }
    if (erros.length === 2) throw erros[0]; return this.resposta(total, de, Resources);
  }
  /* attributes e excludedAttributes. O id e os schemas vão sempre. */
  escolher(x, busca) {
    const le = k => (busca.get(k) || '').split(',').map(s => s.trim().replace(new RegExp(`^${N}(User|Group):`, 'i'), '').toLowerCase()).filter(Boolean), quer = le('attributes'), tira = le('excludedAttributes'); if (!quer.length && !tira.length) return x;
    const r = {}; for (const [k, v] of Object.entries(x)) {
      const n = k.toLowerCase(), subs = l => l.filter(y => y.startsWith(`${n}.`)).map(y => y.slice(n.length + 1)), parte = fn => { const c = o => Object.fromEntries(Object.entries(o).filter(([s]) => fn(s.toLowerCase()))); return Array.isArray(v) ? v.map(c) : objeto(v) ? c(v) : v; };
      if (['id', 'schemas'].includes(n)) r[k] = v; else if (quer.length) { if (quer.includes(n)) r[k] = v; else if (subs(quer).length) r[k] = parte(s => subs(quer).includes(s)); } else if (!tira.includes(n)) r[k] = subs(tira).length ? parte(s => !subs(tira).includes(s)) : v;
    } return r;
  }
  pagina(busca) { const n = (k, p) => { const v = busca.get(k); if (v === null) return p; if (!/^-?\d{1,9}$/.test(v)) throw ruim('invalidValue', `${k} precisa ser um número`); return +v; }; return { de: Math.max(1, n('startIndex', 1)), qtd: Math.min(200, Math.max(0, n('count', 100))) }; }
  resposta(total, de, l) { return { schemas: [`${M}ListResponse`], totalResults: total, startIndex: de, itemsPerPage: l.length, Resources: l }; }
  /* Tudo na mesma transação: a mudança, a versão que avisa os outros nós e a auditoria. */
  async mexer(fn) { try { return await this.p.mudarMeta(t => fn(t, (acao, alvo, det) => new Trabalho(this.p, t, this.p.constructor.SISTEMA, Date.now()).auditar(`SCIM: ${acao}`, alvo, det))); } catch (e) { if (e.code === '23505') throw ruim('uniqueness', 'Já existe uma conta com este userName', 409); throw e; } }

  /* ---------- pessoas ---------- */
  pessoa(u) {
    const { criado, alterado, ...d } = u.scim_dados, local = `${this.url}/Users/${u.id}`, gs = u.grupos.map(g => this.p.objeto('grupo', g)).filter(g => g?.scim);
    return { schemas: [`${N}User`], id: String(u.id), ...d, active: u.ativo, ...(gs.length ? { groups: gs.map(g => ({ value: g.id, $ref: `${this.url}/Groups/${encodeURIComponent(g.id)}`, display: g.scim.nome })) } : {}), meta: { resourceType: 'User', created: criado, lastModified: alterado, location: local } };
  }
  async achar(id, t = this.b, trava = '') { const u = /^\d{1,15}$/.test(id) && await t.um(`SELECT * FROM usuarios WHERE id=$1 AND scim='ativo' ${trava}`, [id]); if (!u) throw new Erro('Pessoa não encontrada', 404); return u; }
  async verPessoa(id) { return this.pessoa(await this.achar(id)); }
  async pessoas(busca, corta) {
    const { de, qtd } = this.pagina(busca), v = [], c = ["scim='ativo'"], f = busca.get('filter');
    for (const [k, x] of f ? filtro(f) : []) { const s = { username: "lower(scim_dados->>'userName')=lower($)", externalid: "scim_dados->>'externalId'=$", displayname: "lower(scim_dados->>'displayName')=lower($)", id: 'id::text=$', active: 'ativo=$', 'emails.value': "EXISTS(SELECT 1 FROM jsonb_array_elements(scim_dados->'emails') e WHERE lower(e->>'value')=lower($))", emails: "EXISTS(SELECT 1 FROM jsonb_array_elements(scim_dados->'emails') e WHERE lower(e->>'value')=lower($))" }[k]; if (!s || (k === 'active') !== (typeof x === 'boolean')) throw ruim('invalidFilter', `Não dá para filtrar por ${k}`); v.push(x); c.push(s.replace('$', `$${v.length}`)); }
    const onde = c.join(' AND '), { n } = await this.b.um(`SELECT count(*)::int n FROM usuarios WHERE ${onde}`, v), l = qtd ? await this.b.q(`SELECT * FROM usuarios WHERE ${onde} ORDER BY id LIMIT ${qtd} OFFSET ${de - 1}`, v) : [];
    return this.resposta(n, de, l.map(u => corta(this.pessoa(u))));
  }
  colunas(d) { const e = (d.emails?.find(x => x.primary) || d.emails?.[0])?.value; return { nome: (d.displayName || d.name?.formatted || [d.name?.givenName, d.name?.familyName].filter(Boolean).join(' ') || d.userName).slice(0, 120), email: /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(e || '') ? e : null }; }
  /* Conta com senha local nunca é tomada: o provedor recebe conflito. */
  async loginLivre(t, userName, id = 0) {
    const l = userName.replace(/[^\p{L}\p{N}._@-]/gu, '_').slice(0, 70), dono = l.length > 1 && await t.um('SELECT * FROM usuarios WHERE lower(login)=lower($1) AND id<>$2 FOR UPDATE', [l, id]);
    return { login: l.length > 1 && !dono ? l : `${l.slice(0, 60)}-${resumo(userName.toLowerCase()).slice(0, 8)}`, base: l, dono };
  }
  async criarPessoa({ active = true, ...d }) {
    const id = await this.mexer(async (t, aud) => {
      const agora = new Date().toISOString(), dados = { ...d, criado: agora, alterado: agora }, { nome, email } = this.colunas(d); if (await t.um("SELECT 1 FROM usuarios WHERE scim='ativo' AND lower(scim_dados->>'userName')=lower($1)", [d.userName])) throw ruim('uniqueness', 'Já existe uma conta com este userName', 409);
      let { login, base, dono } = await this.loginLivre(t, d.userName), u;
      if (dono?.senha) throw ruim('uniqueness', 'Este login é de uma conta local', 409);
      /* Quem volta com o mesmo externalId recupera a conta. Se o nome foi dado a outra pessoa, o histórico antigo fica com a conta antiga. */
      const volta = d.externalId && await t.um("SELECT * FROM usuarios WHERE scim='removido' AND scim_dados->>'externalId'=$1 ORDER BY id DESC LIMIT 1 FOR UPDATE", [d.externalId]);
      if (volta) u = volta; else if (dono && !dono.scim && dono.externo) u = dono;
      if (dono?.scim === 'removido' && dono.id !== u?.id) { await t.q('UPDATE usuarios SET login=$2 WHERE id=$1', [dono.id, `${dono.login.slice(0, 60)}-${dono.id}`]); login = base; }
      if (u) { if (dono?.id === u.id) login = u.login; await t.q("UPDATE usuarios SET login=$2,nome=$3,email=$4,ativo=$5,scim='ativo',scim_dados=$6 WHERE id=$1", [u.id, login, nome, email, active, dados]); if (!active) await this.cortar(t, u.id); }
      else u = await t.um("INSERT INTO usuarios(login,nome,email,ativo,scim,scim_dados) VALUES($1,$2,$3,$4,'ativo',$5) RETURNING id", [login, nome, email, active, dados]);
      await this.p.mudou(t, 'pessoas'); await aud('criar usuário', login, active ? '' : 'desativado'); return u.id;
    }); return this.verPessoa(String(id));
  }
  cortar(t, id) { return t.q('WITH s AS (DELETE FROM sessoes WHERE usuario=$1) DELETE FROM tokens WHERE usuario=$1', [id]); }
  async mudarPessoa(id, fn) {
    await this.mexer(async (t, aud) => {
      const u = await this.achar(id, t, 'FOR UPDATE'), { criado, alterado, ...antes } = u.scim_dados, { active = u.ativo, ...d } = fn({ ...antes, active: u.ativo }); if (JSON.stringify([antes, u.ativo]) === JSON.stringify([d, active])) return;
      const { nome, email } = this.colunas(d); let { login } = u;
      if (d.userName.toLowerCase() !== antes.userName.toLowerCase()) { const x = await this.loginLivre(t, d.userName, u.id); if (x.dono?.senha) throw ruim('uniqueness', 'Este login é de uma conta local', 409); login = x.login; }
      await t.q('UPDATE usuarios SET login=$2,nome=$3,email=$4,ativo=$5,scim_dados=$6 WHERE id=$1', [u.id, login, nome, email, active, { ...d, criado, alterado: new Date().toISOString() }]); if (!active) await this.cortar(t, u.id);
      await this.p.mudou(t, 'pessoas'); await aud('alterar usuário', login, u.ativo === active ? '' : active ? 'reativado' : 'desativado: sessões e tokens encerrados');
    }); return this.verPessoa(id);
  }
  /* A conta não é apagada: os registros e a auditoria continuam dizendo quem fez o quê. */
  async tirarPessoa(id) { await this.mexer(async (t, aud) => { const u = await this.achar(id, t, 'FOR UPDATE'); await t.q("UPDATE usuarios SET ativo=false,scim='removido',externo=NULL,grupos='{}',totp=NULL,recuperacao=NULL WHERE id=$1", [u.id]); await this.cortar(t, u.id); await this.p.mudou(t, 'pessoas'); await aud('remover usuário', u.login, 'desativado e sem grupos'); }); }

  /* ---------- grupos ---------- */
  grupoDe(id) { const g = this.p.objeto('grupo', id); if (!g?.scim || g.id === 'administradores') throw new Erro('Grupo não encontrado', 404); return g; }
  membros(id, t = this.b) { return t.q("SELECT id FROM usuarios WHERE scim='ativo' AND $1=ANY(grupos) ORDER BY id", [id]); }
  grupo(g, ms) { return { schemas: [`${N}Group`], id: g.id, ...(g.scim.externo ? { externalId: g.scim.externo } : {}), displayName: g.scim.nome, ...(ms?.length ? { members: ms.map(m => ({ value: String(m.id), $ref: `${this.url}/Users/${m.id}`, type: 'User' })) } : {}), meta: { resourceType: 'Group', created: g.scim.criado, lastModified: g.scim.alterado, location: `${this.url}/Groups/${encodeURIComponent(g.id)}` } }; }
  quer(busca) { const a = busca?.get('attributes'), e = busca?.get('excludedAttributes'); return a ? /(^|[,:\s])members/i.test(a) : !/(^|[,:\s])members\s*(,|$)/i.test(e || ''); }
  async verGrupo(id, busca) { const g = this.grupoDe(id); return this.grupo(g, this.quer(busca) ? await this.membros(id) : null); }
  async grupos(busca, corta) {
    const { de, qtd } = this.pagina(busca), f = busca.get('filter'), fs = f ? filtro(f) : []; for (const [k] of fs) if (!['displayname', 'externalid', 'id', 'members.value', 'members'].includes(k)) throw ruim('invalidFilter', `Não dá para filtrar por ${k}`);
    let l = this.p.listar('grupo').filter(g => g.scim && g.id !== 'administradores'); for (const [k, v] of fs) { const s = String(v); if (k.startsWith('members')) { const u = this.p.usuarios.get(+s); l = l.filter(g => u?.grupos.includes(g.id)); } else l = l.filter(g => (k === 'displayname' ? g.scim.nome.toLowerCase() === s.toLowerCase() : k === 'id' ? g.id === s : g.scim.externo === s)); }
    const pg = l.slice(de - 1, de - 1 + qtd), r = []; for (const g of pg) r.push(corta(this.grupo(g, this.quer(busca) ? await this.membros(g.id) : null))); return this.resposta(l.length, de, r);
  }
  nomes(g) { return [g.nome, g.id, ...(g.diretorio || [])].map(x => String(x).trim().toLowerCase()); }
  proibir(nome) { const n = nome.trim().toLowerCase(), a = this.p.objeto('grupo', 'administradores'); if (n === 'administradores' || (a && this.nomes(a).includes(n))) throw new Erro('O grupo de administradores não é controlado de fora', 403); }
  async trocarMembros(t, id, novos) {
    const ids = [...new Set(novos.map(x => +x.value))], tem = new Set((await this.membros(id, t)).map(x => x.id)), entra = ids.filter(x => !tem.has(x)), quer = new Set(ids), sai = [...tem].filter(x => !quer.has(x));
    if (entra.length) { const r = await t.q("UPDATE usuarios SET grupos=array_append(grupos,$1) WHERE id=ANY($2) AND scim='ativo' AND NOT $1=ANY(grupos) RETURNING id", [id, entra]); if (r.length !== entra.length) throw ruim('invalidValue', 'Há membro que não existe'); }
    if (sai.length) await t.q('UPDATE usuarios SET grupos=array_remove(grupos,$1) WHERE id=ANY($2)', [id, sai]); if (entra.length || sai.length) await this.p.mudou(t, 'pessoas'); return `entraram ${entra.length}, saíram ${sai.length}`;
  }
  async criarGrupo({ displayName, externalId, members = [] }) {
    this.proibir(displayName); const id = await this.mexer(async (t, aud) => {
      const n = displayName.trim().toLowerCase(), l = this.p.listar('grupo').filter(g => g.id !== 'administradores'); if (l.some(g => g.scim?.nome.toLowerCase() === n)) throw ruim('uniqueness', 'Este grupo já está ligado', 409);
      const livre = l.filter(g => !g.scim), g = livre.find(x => x.nome.toLowerCase() === n) || livre.find(x => x.id.toLowerCase() === n) || livre.find(x => this.nomes(x).includes(n)), agora = new Date().toISOString(), { dono, ...o } = g || { id: `s${resumo(displayName + agora).slice(0, 11)}`, nome: displayName.trim(), diretorio: [] };
      await this.p.gravarObjeto(t, 'grupo', { ...o, scim: { nome: displayName, ...(externalId ? { externo: externalId } : {}), criado: agora, alterado: agora, ...(g ? {} : { novo: true }) } }); await aud(g ? 'ligar grupo' : 'criar grupo', o.nome, await this.trocarMembros(t, o.id, members)); return o.id;
    }); return this.verGrupo(id);
  }
  async mudarGrupo(id, fn) {
    await this.mexer(async (t, aud) => {
      const { dono, ...g } = this.grupoDe(id), antes = { displayName: g.scim.nome, externalId: g.scim.externo, members: (await this.membros(id, t)).map(x => ({ value: String(x.id) })) }, d = fn(antes), n = d.displayName.toLowerCase();
      if (n !== g.scim.nome.toLowerCase()) { this.proibir(d.displayName); if (this.p.listar('grupo').some(x => x.id !== id && x.scim?.nome.toLowerCase() === n)) throw ruim('uniqueness', 'Já existe um grupo com este nome', 409); }
      const { externo, ...s } = g.scim, det = await this.trocarMembros(t, id, d.members || []);
      await this.p.gravarObjeto(t, 'grupo', { ...g, ...(s.novo ? { nome: d.displayName.trim() } : {}), scim: { ...s, nome: d.displayName, ...(d.externalId ? { externo: d.externalId } : {}), alterado: new Date().toISOString() } }); await aud('alterar grupo', g.nome, det);
    }); return this.verGrupo(id);
  }
  /* O grupo continua aqui, porque papéis e registros podem usá-lo. Saem as pessoas e a ligação. */
  async tirarGrupo(id) { await this.mexer(async (t, aud) => { const { dono, scim, ...g } = this.grupoDe(id), det = await this.trocarMembros(t, id, []); await this.p.gravarObjeto(t, 'grupo', g); await aud('desligar grupo', g.nome, det); }); }
}
