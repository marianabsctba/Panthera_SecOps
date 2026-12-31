/* Unidade de trabalho: lê, trava, calcula e grava registros dentro de uma transação. */
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { avaliar, vazio } from './comum/condicoes.js';
import { aplicarEventos, camposOcultos } from './comum/eventos.js';
import { calcular, camposUsados } from './formula.js';
import { andar } from './fluxo.js';
import { arr, Erro, igual } from './base.js';

const COLUNAS = 'id,app,seq,versao,titulo,dados,fluxo,tempos,erros,leitores,editores,relogio,criado,criado_por,atualizado,atualizado_por';
const montar = l => l && { id: l.id, app: l.app, seq: l.seq, versao: l.versao, titulo: l.titulo, v: l.dados, fluxo: l.fluxo, tempos: l.tempos, erros: l.erros || {}, leitores: l.leitores, editores: l.editores, relogio: l.relogio, criado: l.criado, criadoPor: l.criado_por, atualizado: l.atualizado, atualizadoPor: l.atualizado_por };
const clonar = x => structuredClone(x);
const GERIDO = ['codigo', 'estado', 'publicado', 'atualizado', 'historico', 'criador', 'relacionados', 'permissao', 'votacao', 'cast', 'anexo', 'imagem'];
/* Acima disto, o recálculo dos vizinhos vai para a fila. */
const LIMITE_VIZINHOS = 60;

export class Trabalho {
  constructor(p, t, u, agora) { Object.assign(this, { p, t, u, agora, sujos: new Map(), vistos: 0 }); }
  hora() { return new Date(this.agora).toISOString(); }
  como(u) { const w = Object.create(this); w.u = u; return w; }
  get sistema() { return this.como(this.p.constructor.SISTEMA); }

  /* ---------- leitura ---------- */
  async pegar(id, { travar = false, livre = false } = {}) {
    const n = Number(id), r = Number.isSafeInteger(n) && n > 0 ? montar(await this.t.um(`SELECT ${COLUNAS} FROM registros WHERE id=$1${travar ? ' FOR NO KEY UPDATE' : ''}`, [n])) : null;
    if (!r || !this.p.apps.has(r.app) || (!livre && !this.p.ve(this.u, r))) throw new Erro('Registro não encontrado', 404);
    return r;
  }
  /* Vários de uma vez, na ordem pedida. Os que a pessoa não pode ver ficam de fora. */
  async varios(ids) { const l = [...new Set(ids)].map(Number).filter(n => Number.isSafeInteger(n) && n > 0); if (!l.length) return []; const m = new Map((await this.t.q(`SELECT ${COLUNAS} FROM registros WHERE id=ANY($1)`, [l])).map(montar).filter(r => this.p.apps.has(r.app) && this.p.ve(this.u, r)).map(r => [r.id, r])); return l.map(i => m.get(i)).filter(Boolean); }
  /* Títulos dos registros que a pessoa pode ver. */
  async titulos(ids) {
    const l = [...new Set(ids)].filter(Boolean);
    if (!l.length) return new Map();
    return new Map((await this.t.q('SELECT id,app,seq,titulo,leitores FROM registros WHERE id=ANY($1)', [l])).filter(r => this.p.apps.has(r.app) && this.p.ve(this.u, r)).map(r => [r.id, this.p.tituloPara(this.u, r)]));
  }
  async ligados(id, app, campo, max = 1000) { return (await this.t.q('SELECT de FROM vinculos WHERE para=$1 AND app=$2 AND campo=$3 ORDER BY de LIMIT $4', [id, app, campo, max])).map(x => x.de); }
  valor(r, k, extras) {
    if (extras?.has(k)) return extras.get(k);
    const c = this.p.app(r.app).por.get(k);
    switch (c?.tipo) {
      case undefined: return null;
      case 'codigo': return r.seq;
      case 'publicado': return r.criado;
      case 'atualizado': return r.atualizado;
      case 'criador': return [`u:${r.criadoPor}`];
      case 'estado': return r.versao > 1 ? 'Atualizado' : 'Novo';
      default: return r.v[k] ?? null;
    }
  }
  /* Valores de fora do registro que as regras da aplicação leem. */
  async extras(r) {
    const app = this.p.app(r.app), m = new Map();
    for (const k of app.extras) {
      const c = this.p.campoDe(app, k);
      if (!c?.via) { m.set(k, r.id ? await this.ligados(r.id, c.app, c.campo) : []); continue; }
      const vs = (await this.remotos(r, c.via, [c.id.split('.')[1]])).flatMap(x => arr(x[c.id.split('.')[1]]));
      m.set(k, vs.length === 1 && !['lista', 'usuarios'].includes(c.tipo) ? vs[0] : vs);
    }
    return m;
  }
  /* Só os campos pedidos dos registros do outro lado. */
  async remotos(r, via, campos) {
    const alvo = this.p.app(via.tipo === 'ref' ? via.alvo : via.app), par = [campos];
    const sel = `SELECT id,seq,versao,titulo,criado,criado_por,atualizado,(SELECT jsonb_object_agg(k,dados->k) FROM unnest($1::text[]) k WHERE dados->k IS NOT NULL) d FROM registros`;
    let l;
    if (via.tipo === 'ref') { const ids = arr(r.v[via.id]); l = ids.length ? await this.t.q(`${sel} WHERE id=ANY($2)`, [...par, ids]) : []; } else l = r.id ? await this.t.q(`${sel} WHERE id IN (SELECT de FROM vinculos WHERE para=$2 AND app=$3 AND campo=$4)`, [...par, r.id, via.app, via.campo]) : [];
    return l.map(x => { const f = { app: alvo.id, seq: x.seq, versao: x.versao, criado: x.criado, criadoPor: x.criado_por, atualizado: x.atualizado, v: x.d || {} }; return Object.fromEntries([['_titulo', x.titulo || `${alvo.prefixo}-${x.seq}`], ...campos.map(k => [k, this.valor(f, k)])]); });
  }
  async vista(r) {
    const p = this.p, u = this.u, app = p.app(r.app), valores = {}, nomes = {}, refs = [];
    for (const c of app.campos) {
      if (!p.leCampo(u, c)) continue;
      if (c.tipo === 'permissao') { valores[c.id] = r.leitores || []; (r.leitores || []).forEach(x => { nomes[x] = p.pessoa(x); }); continue; }
      if (c.tipo === 'historico' || c.tipo === 'relacionados') { valores[c.id] = null; continue; }
      valores[c.id] = this.valor(r, c.id);
      if (c.tipo === 'ref') refs.push(...arr(valores[c.id]));
      if (['usuarios', 'criador'].includes(c.tipo)) arr(valores[c.id]).forEach(x => { nomes[x] = p.pessoa(x); });
      if (['votacao', 'cast'].includes(c.tipo)) Object.keys(valores[c.id] || {}).forEach(x => { nomes[x] = p.pessoa(x); });
    }
    const t = await this.titulos(refs);
    t.forEach((n, i) => { nomes[i] = n; });
    for (const c of app.campos) if (c.tipo === 'ref' && valores[c.id]) valores[c.id] = valores[c.id].filter(i => t.has(i));
    const f = app.fluxo?.ativo && r.fluxo, no = f && app.fluxo.nos.find(n => n.id === f.no);
    return {
      id: r.id, app: r.app, codigo: p.codigo(r), titulo: p.tituloPara(u, r), versao: r.versao, valores, nomes, erros: Object.fromEntries(Object.entries(r.erros || {}).filter(([k]) => k in valores)),
      criado: r.criado, criadoPor: p.pessoa(`u:${r.criadoPor}`), atualizado: r.atualizado, atualizadoPor: p.pessoa(`u:${r.atualizadoPor}`),
      edita: p.edita(u, r), exclui: p.pode(u, r.app, 'D') && p.edita(u, r),
      fluxo: f ? { ...f, passos: f.passos?.map(x => ({ ...x, por: p.pessoa(`u:${x.por}`), nome: app.fluxo.nos.find(n => n.id === x.no)?.nome || x.no })), nome: no?.nome || '', texto: no?.descricao || '', tipo: no?.tipo, acoes: this.acoes(r).map(({ id, nome, estilo, exige }) => ({ id, nome, estilo, exige })) } : null,
      tempos: (r.tempos || []).filter(x => valores[x.campo] !== undefined),
    };
  }

  /* ---------- cálculo ---------- */
  metrica(r, m) {
    const ps = (r.tempos || []).filter(x => x.campo === m.campo && (!m.valores || m.valores.includes(x.valor)));
    return Math.round(ps.reduce((s, x) => s + ((x.saiu ? Date.parse(x.saiu) : this.agora) - Date.parse(x.entrou)) / 36e5, 0) * 100) / 100;
  }
  paraFormula(c, v) {
    if (vazio(v)) return null;
    if (c.tipo === 'lista') return arr(v).map(x => c.opcoes.find(o => o.id === x)?.nome ?? x);
    if (['usuarios', 'criador'].includes(c.tipo)) return arr(v).map(x => this.p.pessoa(x));
    return v;
  }
  /* Busca de uma vez tudo que as fórmulas leem do outro lado das ligações. */
  async insumos(r) {
    const app = this.p.app(r.app), por = new Map(), m = new Map();
    for (const c of app.campos) if (c.arvore) for (const us of camposUsados(c.arvore)) {
      const f = app.porNome.get(us.nome.toLowerCase());
      if (!['ref', 'relacionados'].includes(f?.tipo)) continue;
      const s = por.get(f.id) || por.set(f.id, new Set()).get(f.id);
      if (us.remoto) s.add(this.p.app(f.tipo === 'ref' ? f.alvo : f.app).porNome.get(us.remoto.toLowerCase())?.id);
    }
    for (const [k, campos] of por) m.set(k, await this.remotos(r, app.por.get(k), [...campos].filter(Boolean)));
    return m;
  }
  calcular(r, ins) {
    const app = this.p.app(r.app), erros = {};
    for (const c of app.campos) if (c.metrica) r.v[c.id] = this.metrica(r, c.metrica);
    const acha = (a, n) => a.porNome.get(n.toLowerCase()) || (() => { throw new Error(`Não existe o campo [${n}]`); })();
    const ctx = {
      agora: this.agora,
      campo: n => { const c = acha(app, n); return ['ref', 'relacionados'].includes(c.tipo) ? (ins.get(c.id) || []).map(x => x._titulo) : this.paraFormula(c, this.valor(r, c.id)); },
      pesos: n => { const c = acha(app, n), p = arr(r.v[c.id]).map(x => c.opcoes?.find(o => o.id === x)?.peso ?? 0); return p.length > 1 ? p.reduce((a, b) => a + b, 0) : p[0] ?? null; },
      referencia: (n, m) => {
        const c = acha(app, n);
        if (c.tipo === 'subform') { const d = acha(this.p.app(c.sub), m); return arr(r.v[c.id]).map(l => this.paraFormula(d, l[d.id])); }
        const d = acha(this.p.app(c.tipo === 'ref' ? c.alvo : c.app), m);
        return (ins.get(c.id) || []).map(x => this.paraFormula(d, x[d.id]));
      },
    };
    const calc = app.campos.filter(c => c.arvore);
    /* Repete até estabilizar, porque um cálculo pode usar outro. */
    for (let i = 0; i < 8; i++) {
      let mudou = false;
      for (const c of calc) {
        let v = null;
        try {
          v = calcular(c.arvore, ctx);
          if (typeof v === 'boolean') v = v ? 'Sim' : 'Não';
          if (Array.isArray(v) && c.tipo !== 'lista') v = v.flat(9).filter(x => !vazio(x)); 
          if (Array.isArray(v) && c.tipo !== 'lista') v = v.length > 1 ? v.join(', ') : v[0] ?? null;
          if (c.tipo === 'numero' && !vazio(v)) v = Math.round(Number(v) * 1e4) / 1e4;
          v = this.normalizar(c, v); delete erros[c.id];
        } catch (e) { erros[c.id] = e.message; v = null; }
        if (!igual(v, r.v[c.id])) { this.por(r, c.id, v); mudou = true; }
      }
      if (!mudou) break;
    }
    r.erros = erros;
  }
  /* Vazio nunca é gravado: a ausência da chave é o vazio. */
  por(r, k, v) { if (vazio(v)) delete r.v[k]; else r.v[k] = v; }

  /* ---------- conferência de valores ---------- */
  normalizar(c, v) {
    if (vazio(v)) return null;
    const ruim = m => { throw new Erro(`${c.nome}: ${m}`, 400, { [c.id]: m }); };
    const limite = (l, m) => (m && l.length > m ? ruim(`aceita no máximo ${m} ${m === 1 ? 'item' : 'itens'}`) : l);
    switch (c.tipo) {
      case 'texto': { if (typeof v === 'object') ruim('não é um texto'); const s = String(v).replaceAll('\0', ''); if (s.length > (c.max || 50000)) ruim(`aceita até ${c.max || 50000} caracteres`); return c.longo ? s : s.trim() || null; }
      case 'numero': { const n = typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.')); if (!Number.isFinite(n) || Math.abs(n) > 1e15) ruim('não é um número válido'); if (c.minimo !== undefined && n < c.minimo) ruim(`o mínimo é ${c.minimo}`); if (c.maximo !== undefined && n > c.maximo) ruim(`o máximo é ${c.maximo}`); return n; }
      case 'data': { const d = new Date(typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) ? `${v}T12:00:00Z` : v); if (Number.isNaN(+d) || d.getUTCFullYear() < 1900 || d.getUTCFullYear() > 9999) ruim('não é uma data válida'); return d.toISOString(); }
      case 'lista': return limite([...new Set(arr(v).map(x => { const s = String(x), o = c.opcoes.find(k => k.id === s) || c.opcoes.find(k => k.nome.toLowerCase() === s.toLowerCase() || String(k.num) === s); return o ? o.id : ruim(`"${s.slice(0, 60)}" não está na lista`); }))], c.multiplo ? 0 : 1);
      case 'usuarios': return limite([...new Set(arr(v).map(x => { const [t, id] = String(x).split(':'); if (!(t === 'u' ? this.p.usuarios.has(+id) : t === 'g' && this.p.objeto('grupo', id))) ruim('pessoa ou grupo não encontrado'); return `${t}:${t === 'u' ? +id : id}`; }))], c.multiplo ? 0 : 1);
      case 'ref': return limite([...new Set(arr(v).map(x => { const n = Number(x); return Number.isSafeInteger(n) && n > 0 ? n : ruim('registro não encontrado'); }))], c.multiplo ? 0 : 1);
      case 'ip': { const s = String(v).trim(), [ip, m] = s.split('/'); if (!isIP(ip) || (m !== undefined && !(/^\d+$/.test(m) && +m <= (isIP(ip) === 4 ? 32 : 128)))) ruim('não é um endereço IP'); return s; }
      case 'links': return arr(v).slice(0, 100).map(l => { let x; try { x = new URL(l?.url); } catch { ruim('endereço inválido'); } if (!['http:', 'https:', 'mailto:'].includes(x.protocol)) ruim('use um endereço http, https ou mailto'); return { nome: String(l.nome || l.url).slice(0, 200), url: x.href }; });
      case 'subform': { const s = this.p.app(c.sub); return limite(arr(v), 500).map((l, i) => { const o = { _id: String(l._id || `${this.agora.toString(36)}${i}`).slice(0, 40) }; for (const k of s.campos) { const x = this.normalizar(k, l[k.id]); if (k.obrigatorio && vazio(x)) ruim(`${k.nome} é obrigatório em cada linha`); if (!vazio(x)) o[k.id] = x; } return o; }); }
      case 'matriz': { const o = {}; for (const l of c.linhas) { const k = arr(v[l.id]).filter(x => c.colunas.some(y => y.id === x)); if (k.length) o[l.id] = c.multiplo ? k : k.slice(0, 1); } return o; }
      default: return v;
    }
  }
  /* A referência precisa existir, ser da aplicação certa e estar visível para quem grava. */
  async conferirRefs(app, r, antes, mudados) {
    const ids = mudados.filter(c => c.tipo === 'ref').flatMap(c => arr(r.v[c.id]));
    const achados = ids.length ? new Map((await this.t.q('SELECT id,app,leitores FROM registros WHERE id=ANY($1)', [ids])).map(x => [x.id, x])) : null;
    for (const c of mudados) {
      if (c.tipo !== 'ref') continue;
      const ja = new Set(arr(antes?.v[c.id]));
      for (const i of arr(r.v[c.id])) { const x = achados.get(i); if (!ja.has(i) && (!x || x.app !== c.alvo || !this.p.ve(this.u, x))) throw new Erro(`${c.nome}: registro não encontrado`, 400, { [c.id]: 'registro não encontrado' }); }
    }
  }
  /* Ligação que a pessoa não enxerga não some porque ela salvou o formulário. */
  async juntarOcultos(c, novo, atual) {
    const fora = arr(atual).filter(i => !arr(novo).includes(i));
    if (!fora.length || this.u.admin) return novo;
    const vis = await this.titulos(fora), oc = fora.filter(i => !vis.has(i));
    return oc.length ? [...arr(novo), ...oc] : novo;
  }

  /* ---------- gravação ---------- */
  async salvar(appId, id, entrada, { origem = 'tela', versao, exigir = !this.u.sistema, interno = false } = {}) {
    const p = this.p, u = this.u, antes = id ? await this.pegar(id, { travar: true }) : null, app = p.app(antes ? antes.app : appId), quando = this.hora();
    if (antes && !interno && !p.edita(u, antes)) throw new Erro('Você não pode alterar este registro', 403);
    if (!antes) p.exigir(u, app.id, 'C');
    if (app.tipo === 'subformulario') throw new Erro('Um subformulário não tem registros próprios');
    if (antes && versao !== undefined && versao !== antes.versao) throw new Erro('Outra pessoa salvou este registro enquanto você editava. Recarregue para ver a versão nova.', 409);
    const r = antes ? clonar(antes) : { id: 0, app: app.id, seq: 0, versao: 0, v: {}, fluxo: null, tempos: null, erros: {}, criado: quando, criadoPor: u.id };
    if (!antes) for (const c of app.campos) if (c.padrao !== undefined && !Object.hasOwn(entrada, c.id)) this.por(r, c.id, c.padrao === 'agora' ? quando : c.padrao === 'eu' ? (u.id ? [`u:${u.id}`] : null) : clonar(c.padrao));
    const mudados = [];
    for (const [k, v] of Object.entries(entrada)) {
      const c = app.por.get(k);
      if (!c) throw new Erro(`Campo desconhecido: ${k}`);
      if (GERIDO.includes(c.tipo) || c.formula || c.metrica) { if (interno) this.por(r, k, v); continue; }
      let n = this.normalizar(c, v);
      if (c.tipo === 'ref' && antes) n = await this.juntarOcultos(c, n, antes.v[k]);
      if (igual(n, r.v[k])) continue;
      if (!p.editaCampo(u, c)) throw new Erro(`Você não pode alterar ${c.nome}`, 403, { [k]: 'sem permissão' });
      if (c.travado && !u.sistema) throw new Erro(`${c.nome} só muda pelo workflow`, 400, { [k]: 'só muda pelo workflow' });
      this.por(r, k, n); mudados.push(c);
    }
    await this.conferirRefs(app, r, antes, mudados);
    const ext = await this.extras(r), ctx = { agora: this.agora, identidades: u.identidades };
    const ler = k => this.valor(r, k, ext), lerAntes = k => (antes ? this.valor(antes, k, ext) : null);
    /* O servidor repete os eventos que o formulário mostrou: a tela ajuda, mas quem decide é aqui. */
    const ev = aplicarEventos(app, r.v, { anterior: antes?.v || null, ctx, extra: ler });
    for (const [k, v] of Object.entries(ev.mudancas)) this.por(r, k, this.normalizar(app.por.get(k), v));
    if (exigir) {
      const ocultos = camposOcultos(app, ev.ocultos), falta = {};
      for (const c of app.campos) {
        if (ocultos.has(c.id) || !p.leCampo(u, c)) continue;
        const trocou = !igual(r.v[c.id], antes?.v[c.id]);
        if ((c.obrigatorio || ev.obrigatorios.has(c.id)) && vazio(ler(c.id))) falta[c.id] = 'preencha este campo';
        if (antes && ev.leitura.has(c.id) && trocou && Object.hasOwn(entrada, c.id)) falta[c.id] = 'somente leitura neste momento';
        if (ev.opcoes[c.id] && trocou && arr(r.v[c.id]).some(x => !ev.opcoes[c.id].includes(x))) falta[c.id] = 'opção não disponível neste momento';
      }
      if (Object.keys(falta).length) throw new Erro(`Confira: ${Object.keys(falta).map(k => app.por.get(k).nome).join(', ')}`, 400, falta);
    }
    for (const c of app.campos) if (c.unico && !vazio(r.v[c.id]) && !igual(r.v[c.id], antes?.v[c.id])) {
      /* A trava impede que dois nós gravem o mesmo valor ao mesmo tempo. */
      await this.trancar(`unico:${app.id}:${c.id}:${JSON.stringify(r.v[c.id])}`);
      if (await this.t.um('SELECT 1 FROM registros WHERE app=$1 AND dados @> $2 AND id<>$3 LIMIT 1', [app.id, { [c.id]: r.v[c.id] }, r.id])) throw new Erro(`Já existe um registro com este valor em ${c.nome}`, 400, { [c.id]: 'valor repetido' });
    }
    if (!antes) {
      r.id = (await this.t.um("SELECT nextval(pg_get_serial_sequence('registros','id')) n")).n;
      r.seq = (await this.t.um('SELECT nextval($1::regclass) n', [`cod_${app.id}`])).n;
    }
    this.cronometrar(app, r, antes?.v);
    const ins = await this.insumos(r);
    this.calcular(r, ins);
    const efeitos = app.fluxo?.ativo ? this.mover(app, r, antes, ler, ins) : [];
    await this.gravar(r, antes);
    await this.registrar(app, r, antes, origem);
    await this.avisarMudancas(app, r, antes, ler, lerAntes, efeitos);
    for (const f of p.listar('feed')) if (f.ativo && f.tipo === 'copia' && f.gatilho?.app === app.id && f.gatilho.campos.some(k => !igual(r.v[k], antes?.v[k]))) await this.sistema.copiar(f, r);
    return r;
  }
  async trancar(chave) { await this.t.q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [chave]); }
  /* Grava a linha, as ligações e o texto de busca. */
  async gravar(r, antes) {
    const p = this.p, app = p.app(r.app);
    r.versao++; r.atualizado = this.hora(); r.atualizadoPor = this.u.id;
    await this.escrever(r, antes);
    const muda = app.campos.filter(c => c.tipo === 'ref' && !igual(r.v[c.id], antes?.v[c.id])).map(c => c.id);
    if (muda.length) {
      if (antes) await this.t.q('DELETE FROM vinculos WHERE de=$1 AND campo=ANY($2)', [r.id, muda]);
      const ls = muda.flatMap(k => arr(r.v[k]).map(i => [k, i]));
      if (ls.length) await this.t.q('INSERT INTO vinculos(de,app,campo,para) SELECT $1,$2,k,i FROM unnest($3::text[],$4::bigint[]) x(k,i) ON CONFLICT DO NOTHING', [r.id, r.app, ls.map(x => x[0]), ls.map(x => x[1])]);
    }
    if (p.dependentes(r.app).length) { const s = this.sujos.get(r.id); this.sujos.set(r.id, { r, antes: s ? s.antes : antes }); }
  }
  async escrever(r) {
    const p = this.p, app = p.app(r.app), ch = app.por.get(app.chave);
    Object.assign(r, p.permissaoDe(r));
    if (ch.tipo === 'ref') r.titulo = (await this.t.q('SELECT titulo FROM registros WHERE id=ANY($1)', [arr(r.v[ch.id])])).map(x => x.titulo).join(', ');
    else r.titulo = ch.tipo === 'codigo' ? '' : p.legivel(ch, this.valor(r, ch.id), { curto: true }).slice(0, 500);
    /* Campo privado fica fora do texto de busca, para a busca não revelar o que ele guarda. */
    const busca = app.campos.filter(c => ['texto', 'ip', 'lista'].includes(c.tipo) && !c.privado && !vazio(r.v[c.id])).map(c => p.legivel(c, r.v[c.id]).slice(0, 4000)).join('\n').toLowerCase().slice(0, 60000);
    r.relogio = !!app.relogio && r.fluxo?.estado !== 'concluido';
    await this.t.q(`INSERT INTO registros(id,app,seq,versao,titulo,dados,fluxo,tempos,erros,leitores,editores,busca,relogio,criado,criado_por,atualizado,atualizado_por) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
      ON CONFLICT(id) DO UPDATE SET versao=$4,titulo=$5,dados=$6,fluxo=$7,tempos=$8,erros=$9,leitores=$10,editores=$11,busca=$12,relogio=$13,atualizado=$16,atualizado_por=$17`,
    [r.id, r.app, r.seq, r.versao, r.titulo, r.v, r.fluxo, r.tempos ? JSON.stringify(r.tempos) : null, r.erros, r.leitores, r.editores, busca, r.relogio, r.criado, r.criadoPor, r.atualizado, r.atualizadoPor]);
  }
  async registrar(app, r, antes, origem, acao) {
    const mud = acao ? { _acao: ['', acao] } : {}, cs = app.campos.filter(c => !c.formula && !c.metrica && !igual(r.v[c.id], antes?.v[c.id]));
    const ids = cs.filter(c => c.tipo === 'ref').flatMap(c => [...arr(antes?.v[c.id]), ...arr(r.v[c.id])]), titulos = ids.length ? await this.sistema.titulos(ids) : null;
    for (const c of cs) mud[c.id] = [antes?.v[c.id], r.v[c.id]].map(v => this.p.legivel(c, v ?? null, { titulos }).slice(0, 4000));
    if (Object.keys(mud).length || !antes) await this.t.q('INSERT INTO historico(registro,quando,usuario,origem,mudancas) VALUES($1,$2,$3,$4,$5)', [r.id, this.hora(), this.u.id, origem, mud]);
  }
  cronometrar(app, r, vAntes) {
    const cs = app.cronometro || [];
    if (!cs.length || (vAntes && cs.every(k => igual(vAntes[k], r.v[k])) && igual(vAntes[app.cronometroDe], r.v[app.cronometroDe]))) return;
    const quando = this.hora(); r.tempos = clonar(r.tempos || []);
    for (const x of r.tempos) x.saiu ??= quando;
    const fim = (app.fimCronometro || []).includes(arr(r.v[cs[0]])[0]);
    if (!fim) for (const k of cs) { const v = arr(r.v[k])[0]; if (v) r.tempos.push({ campo: k, valor: v, de: arr(r.v[app.cronometroDe]), entrou: quando, saiu: null }); }
    r.tempos = r.tempos.filter(x => x.saiu !== x.entrou).slice(-300);
  }

  /* ---------- vizinhos ---------- */
  /* No fim da transação, recalcula uma vez cada registro que lê os que mudaram. */
  async concluir() {
    while (this.sujos.size) {
      const lote = [...this.sujos.values()]; this.sujos.clear();
      const viz = new Set();
      for (const { r, antes } of lote) for (const d of this.p.dependentes(r.app)) {
        if (d.lado === 'ref') { if (antes) (await this.ligados(r.id, d.app, d.campo, 5000)).forEach(i => viz.add(i)); } else [...arr(r.v[d.campo]), ...arr(antes?.v[d.campo])].forEach(i => viz.add(i));
      }
      const ids = [...viz].sort((a, b) => a - b);
      for (const i of ids.slice(0, LIMITE_VIZINHOS)) await this.recalcular(i);
      if (ids.length > LIMITE_VIZINHOS) await this.p.enfileirar(this.t, 'recalcular', { ids: ids.slice(LIMITE_VIZINHOS) });
      if (++this.vistos > 12) break;
    }
  }
  async recalcular(id, { sempre = false } = {}) {
    const s = this.sistema, r0 = montar(await this.t.um(`SELECT ${COLUNAS} FROM registros WHERE id=$1 FOR NO KEY UPDATE`, [id]));
    if (!r0 || !this.p.apps.has(r0.app)) return false;
    const r = clonar(r0), app = this.p.app(r.app), ins = await s.insumos(r);
    s.calcular(r, ins);
    const ext = await s.extras(r), ler = k => s.valor(r, k, ext), no = app.fluxo?.ativo && r.fluxo?.estado === 'andamento' && app.fluxo.nos.find(n => n.id === r.fluxo.no);
    /* Um nó de espera pode estar aguardando justamente este cálculo. */
    const efeitos = no?.tipo === 'esperar' ? s.mover(app, r, r0, ler, ins) : [], andou = no && r.fluxo.no !== no.id;
    const ch = app.por.get(app.chave);
    if (!sempre && !andou && igual(r.v, r0.v) && igual(r.erros, r0.erros) && ch.tipo !== 'ref') return false;
    if (andou) { await s.gravar(r, r0); await s.registrar(app, r, r0, 'workflow'); } else {
      /* Recálculo não muda a versão: quem está editando não perde o trabalho por causa dele. */
      await s.escrever(r);
      if (!igual(r.v, r0.v) || r.titulo !== r0.titulo) if (this.p.dependentes(r.app).length) this.sujos.set(r.id, { r, antes: r0 });
    }
    await s.avisarMudancas(app, r, r0, ler, k => s.valor(r0, k, ext), efeitos);
    return true;
  }

  /* ---------- workflow ---------- */
  mover(app, r, antes, ler, ins, forcar) {
    const efeitos = [], u = this.u;
    if (!r.fluxo) {
      if (antes && !forcar) return efeitos;
      r.fluxo = { no: app.fluxo.nos.find(n => n.tipo === 'inicio').id, estado: 'andamento', versao: app.fluxo.versao || 1, passos: [] };
    }
    if (r.fluxo.estado === 'concluido') return efeitos;
    const de = r.fluxo.no;
    andar(app.fluxo, r.fluxo, ler, { agora: this.agora, identidades: u.identidades, anterior: k => (antes ? this.valor(antes, k) : null) }, {
      atualizar: n => {
        const va = clonar(r.v);
        for (const [k, v] of Object.entries(n.valores || {})) this.por(r, k, v === 'agora' ? this.hora() : v === 'eu' ? (u.id ? [`u:${u.id}`] : null) : typeof v === 'string' && v.startsWith('campo:') ? clonar(ler(v.slice(6))) : this.normalizar(app.por.get(k), v));
        this.cronometrar(app, r, va); this.calcular(r, ins);
      },
      notificar: n => efeitos.push({ aviso: n }), evento: n => efeitos.push({ feed: n.feed }),
    });
    if (r.fluxo.no !== de) { r.fluxo.desde = this.hora(); r.fluxo.passos = [...(r.fluxo.passos || []), { no: r.fluxo.no, quando: r.fluxo.desde, por: u.id }].slice(-60); }
    return efeitos;
  }
  acoes(r) {
    const app = this.p.app(r.app), u = this.u;
    if (!app.fluxo?.ativo || r.fluxo?.estado !== 'andamento' || !this.p.edita(u, r)) return [];
    if (app.fluxo.nos.find(n => n.id === r.fluxo.no)?.tipo !== 'acao') return [];
    return app.fluxo.transicoes.filter(x => x.de === r.fluxo.no && (u.admin || !x.grupos?.length || x.grupos.some(g => u.grupos.has(g))));
  }
  async agir(id, transicao, versao) {
    const antes = await this.pegar(id, { travar: true }), app = this.p.app(antes.app), u = this.u;
    if (versao !== undefined && versao !== antes.versao) throw new Erro('O registro mudou. Recarregue antes de continuar.', 409);
    const x = this.acoes(antes).find(k => k.id === transicao);
    if (!x) throw new Erro('Esta ação não está disponível para você agora', 403);
    const r = clonar(antes), ext = await this.extras(r), ler = k => this.valor(r, k, ext);
    const falta = Object.fromEntries((x.exige || []).filter(k => vazio(ler(k))).map(k => [k, `necessário para "${x.nome}"`]));
    if (Object.keys(falta).length) throw new Erro(`Para "${x.nome}", preencha: ${Object.keys(falta).map(k => app.por.get(k).nome).join(', ')}`, 400, falta);
    if (x.regra && !avaliar(x.regra, ler, { agora: this.agora, identidades: u.identidades })) throw new Erro(x.recusa || 'As condições para esta ação ainda não foram atendidas');
    const ins = await this.insumos(r);
    r.fluxo.no = x.para; r.fluxo.passos = [...(r.fluxo.passos || []), { no: x.para, quando: this.hora(), por: u.id, acao: x.nome }];
    const efeitos = this.mover(app, r, antes, ler, ins);
    await this.gravar(r, antes); await this.registrar(app, r, antes, 'workflow', x.nome);
    await this.avisarMudancas(app, r, antes, ler, k => this.valor(antes, k, ext), efeitos);
    return r;
  }
  async reiniciar(id) {
    const a = await this.pegar(id, { travar: true }), app = this.p.app(a.app);
    if (!app.fluxo?.ativo) throw new Erro('A aplicação não tem workflow ativo');
    if (!this.p.edita(this.u, a)) throw new Erro('Você não pode alterar este registro', 403);
    const r = clonar(a), ext = await this.extras(r), ins = await this.insumos(r); r.fluxo = null;
    /* Volta também os campos que só o workflow muda. */
    for (const c of app.campos) if (c.travado) this.por(r, c.id, clonar(c.padrao));
    this.cronometrar(app, r, a.v); this.calcular(r, ins);
    this.mover(app, r, a, k => this.valor(r, k, ext), ins, true);
    await this.gravar(r, a); await this.registrar(app, r, a, 'workflow', 'Reiniciar workflow');
    return r;
  }

  /* ---------- avisos ---------- */
  async avisarMudancas(app, r, antes, ler, lerAntes, efeitos) {
    const ctx = { agora: this.agora, identidades: this.u.identidades, anterior: lerAntes };
    for (const n of app.avisos || []) if (n.ativo !== false && (n.quando !== 'criar' || !antes) && avaliar(n.regra, ler, ctx)) await this.avisar(app, r, n);
    for (const e of efeitos) if (e.aviso) await this.avisar(app, r, e.aviso); else await this.p.enfileirar(this.t, 'feed', { feed: e.feed, registro: r.id });
  }
  async avisar(app, r, n) {
    const p = this.p, alvos = new Set();
    const junta = x => { const [t, id] = String(x).split(':'); if (t === 'u' && +id) alvos.add(+id); if (t === 'g') for (const k of p.usuarios.values()) if (k.ativo && k.grupos.includes(id)) alvos.add(k.id); };
    for (const x of n.para || []) if (x.startsWith('campo:')) arr(this.valor(r, x.slice(6))).forEach(junta); else junta(x);
    const modelo = `${n.assunto || n.nome}\u0000${n.corpo || ''}`, usados = [...modelo.matchAll(/\[([^\]]+)\]/g)].map(m => app.porNome.get(m[1].toLowerCase())).filter(Boolean), refs = usados.filter(c => c.tipo === 'ref').flatMap(c => arr(r.v[c.id]));
    for (const id of alvos) {
      const u = p.usuarios.get(id)?.ativo && p.ficha(id);
      /* Quem não pode abrir o registro também não recebe o aviso. */
      if (!u || !p.ve(u, r)) continue;
      const titulos = refs.length ? await this.como(u).titulos(refs) : null;
      const [assunto, corpo] = modelo.replace(/\[([^\]]+)\]/g, (m, k) => { const c = app.porNome.get(k.toLowerCase()); return !c ? m : p.leCampo(u, c) ? (c.tipo === 'codigo' ? p.codigo(r) : p.legivel(c, this.valor(r, c.id), { curto: true, titulos })) || '(vazio)' : '(restrito)'; }).split('\u0000');
      await this.t.q('INSERT INTO avisos(usuario,quando,assunto,corpo,registro) VALUES($1,$2,$3,$4,$5)', [id, this.hora(), assunto, corpo, r.id]);
      if (p.correio && p.usuarios.get(id).email) await p.enfileirar(this.t, 'email', { para: p.usuarios.get(id).email, assunto, corpo, registro: r.id });
    }
  }

  /* ---------- outras ações ---------- */
  async excluir(id) {
    const r = await this.pegar(id, { travar: true });
    this.p.exigir(this.u, r.app, 'D'); if (!this.p.edita(this.u, r)) throw new Erro('Você não pode excluir este registro', 403);
    await this.auditar('excluir registro', this.p.codigo(r), r.titulo);
    await this._excluir(r);
  }
  async _excluir(r) {
    for (const [appId, app] of this.p.apps) for (const c of app.campos) if (c.tipo === 'ref' && c.alvo === r.app) for (const i of await this.ligados(r.id, appId, c.id, 100000)) {
      const x = await this.pegar(i, { travar: true, livre: true });
      if (app.nivelDe === c.id) await this._excluir(x);
      else await this.sistema.salvar(null, i, { [c.id]: arr(x.v[c.id]).filter(k => k !== r.id) }, { origem: 'exclusão de registro ligado', exigir: false });
    }
    await this.t.q('DELETE FROM registros WHERE id=$1', [r.id]);
    this.sujos.set(r.id, { r: { ...r, v: {} }, antes: r });
  }
  /* Liga ou desliga pelo lado de lá da referência. */
  async vincular(id, campo, alvo, ligar = true) {
    const r = await this.pegar(id), c = this.p.app(r.app).por.get(campo);
    if (c?.tipo !== 'relacionados' || !this.p.leCampo(this.u, c)) throw new Erro('Campo de relação não encontrado', 404);
    const x = await this.pegar(alvo, { travar: true }), f = this.p.app(c.app).por.get(c.campo), atual = arr(x.v[c.campo]);
    if (x.app !== c.app) throw new Erro('O registro é de outra aplicação');
    return this.salvar(null, x.id, { [c.campo]: ligar ? (f.multiplo ? [...atual, r.id] : [r.id]) : atual.filter(i => i !== r.id) }, { exigir: false });
  }
  async votar(id, campo, opcao) {
    const a = await this.pegar(id, { travar: true }), c = this.p.app(a.app).por.get(campo);
    if (!['votacao', 'cast'].includes(c?.tipo) || !this.p.leCampo(this.u, c)) throw new Erro('Campo não encontrado', 404);
    if (!c.opcoes.some(o => o.id === opcao)) throw new Erro('Opção inválida');
    return this.salvar(null, id, { [campo]: { ...a.v[campo], [`u:${this.u.id}`]: opcao } }, { interno: true, exigir: false });
  }
  async historico(id) {
    const r = await this.pegar(id), app = this.p.app(r.app), p = this.p, u = this.u;
    const mostra = k => { const c = app.por.get(k); return k === '_acao' || (c && p.leCampo(u, c) && (c.tipo !== 'ref' || (p.pode(u, c.alvo, 'R') && !p.app(c.alvo).campos.some(x => x.tipo === 'permissao')))); };
    return (await this.t.q('SELECT * FROM historico WHERE registro=$1 ORDER BY id DESC LIMIT 300', [r.id])).map(h => ({ quando: h.quando, usuario: p.pessoa(`u:${h.usuario}`), origem: h.origem, mudancas: Object.entries(h.mudancas).filter(([k]) => mostra(k)).map(([k, [de, para]]) => ({ campo: k === '_acao' ? 'Ação' : app.por.get(k).nome, de, para })) }));
  }
  /* Trilha encadeada: cada linha leva o resumo da anterior, e a trava mantém a ordem entre os nós. */
  async auditar(acao, alvo = '', detalhe = '') {
    await this.t.q('SELECT pg_advisory_xact_lock(815003)');
    const quando = new Date().toISOString(), ant = (await this.t.um('SELECT elo FROM auditoria ORDER BY id DESC LIMIT 1'))?.elo || '', l = [quando, this.u?.id ?? null, acao, String(alvo), String(detalhe)];
    await this.t.q('INSERT INTO auditoria(quando,usuario,acao,alvo,detalhe,elo) VALUES($1,$2,$3,$4,$5,$6)', [...l, elo(ant, l)]);
  }
  /* Copia da biblioteca o que combina com o registro e marca como não aplicável o que deixou de combinar. */
  async copiar(f, reg) {
    const alvo = arr(this.valor(reg, f.gatilho.compara)), r = { criados: 0, dispensados: 0 }, origem = `feed: ${f.nome}`;
    const levar = (mapa, de) => Object.fromEntries(Object.entries(mapa).map(([para, k]) => [para, this.valor(de, k)]).filter(([, v]) => !vazio(v)));
    const ler = async (sql, v) => (await this.t.q(`SELECT ${COLUNAS} FROM registros WHERE ${sql} ORDER BY id`, v)).map(montar);
    const ja = await ler('id IN (SELECT de FROM vinculos WHERE para=$1 AND app=$2 AND campo=$3)', [reg.id, f.destino, f.vinculo]);
    for (const b of await ler('app=$1', [f.fonte])) {
      const ex = ja.find(x => arr(x.v[f.origem])[0] === b.id), st = ex && f.dispensa && arr(ex.v[f.dispensa.campo])[0];
      if (arr(this.valor(b, f.compara)).some(x => alvo.includes(x)) && (!f.filtro || avaliar(f.filtro, k => this.valor(b, k), { agora: this.agora }))) {
        if (ex) { if (f.dispensa && f.dispensa.valor.includes(st)) await this.salvar(null, ex.id, { [f.dispensa.campo]: f.dispensa.volta }, { origem }); continue; }
        const n = await this.salvar(f.destino, null, { ...levar(f.mapa, b), [f.origem]: [b.id], [f.vinculo]: [reg.id] }, { origem }); r.criados++;
        if (f.filhos) for (const x of await ler('id IN (SELECT de FROM vinculos WHERE para=$1 AND app=$2 AND campo=$3)', [b.id, f.filhos.fonte, f.filhos.pai])) { await this.salvar(f.filhos.destino, null, { ...levar(f.filhos.mapa, x), [f.filhos.vinculo]: [n.id], ...(f.filhos.tambem ? { [f.filhos.tambem]: [reg.id] } : {}) }, { origem }); r.criados++; }
      } else if (ex && f.dispensa?.se.includes(st)) {
        await this.salvar(null, ex.id, { [f.dispensa.campo]: f.dispensa.valor }, { origem }); r.dispensados++;
        if (f.filhos) for (const x of await ler('id IN (SELECT de FROM vinculos WHERE para=$1 AND app=$2 AND campo=$3)', [ex.id, f.filhos.destino, f.filhos.vinculo])) if (f.dispensa.se.includes(arr(x.v[f.dispensa.campo])[0])) await this.salvar(null, x.id, { [f.dispensa.campo]: f.dispensa.valor }, { origem });
      }
    }
    return r;
  }
}
const elo = (ant, l) => createHash('sha256').update(JSON.stringify([ant, ...l])).digest('hex');
export async function conferirAuditoria(banco) {
  let ant = '', id = 0, n = 0;
  for (;;) {
    const ls = await banco.q('SELECT * FROM auditoria WHERE id>$1 ORDER BY id LIMIT 5000', [id]);
    if (!ls.length) return { integra: true, total: n };
    for (const l of ls) { if (elo(ant, [l.quando, l.usuario, l.acao, l.alvo, l.detalhe]) !== l.elo) return { integra: false, em: l.id }; ant = l.elo; id = l.id; n++; }
  }
}
