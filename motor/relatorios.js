/* Busca avançada em SQL: filtros com lógica, permissão, ordenação e estatística resolvidos no banco.
   Todo valor vai como parâmetro. Nome de campo só entra no texto depois de achado no metadado. */
import { arvoreLogica, OPERADORES, vazio } from './comum/condicoes.js';
import { arr, Erro } from './base.js';

const DATAS = ['data', 'publicado', 'atualizado'], FUSO = 'America/Sao_Paulo';
const ESCALA = { semana: 'YYYY-MM-DD', dia: 'YYYY-MM-DD', mes: 'YYYY-MM', ano: 'YYYY', hora: 'HH24"h"' };

export class Consulta {
  constructor(w, def) {
    this.w = w; this.p = w.p; this.u = w.u; this.app = w.p.app(def.app); this.def = def; this.par = []; this.n = 0;
    this.p.exigir(this.u, this.app.id, 'R');
  }
  v(x) { this.par.push(x); return `$${this.par.length}`; }
  campo(k) { if (typeof k !== 'string' || !this.p.leCaminho(this.u, this.app, k)) throw new Erro(`Você não tem acesso ao campo "${k}" ou ele não existe`, 403); return this.p.campoDe(this.app, k); }
  acesso(a) { return this.u.admin ? 'true' : `(${a}.leitores IS NULL OR ${a}.leitores && ${this.v(this.u.identidades)}::text[])`; }
  /* Expressão SQL do valor, como texto. c.id já passou pelo metadado, que só aceita [a-z0-9_]. */
  texto(c, a = 'r') { return c.tipo === 'codigo' ? `${a}.seq::text` : c.tipo === 'estado' ? `(CASE WHEN ${a}.versao>1 THEN 'Atualizado' ELSE 'Novo' END)` : `(${a}.dados->>'${c.id}')`; }
  numero(c, a = 'r') { return c.tipo === 'codigo' ? `${a}.seq::numeric` : `(${a}.dados->>'${c.id}')::numeric`; }
  data(c, a = 'r') { return c.tipo === 'publicado' ? `${a}.criado` : c.tipo === 'atualizado' ? `${a}.atualizado` : `(${a}.dados->>'${c.id}')::timestamptz`; }

  condicao({ campo, op, valor }) {
    if (!OPERADORES[op] || ['mudou', 'mudouPara'].includes(op)) throw new Erro(`O operador "${op}" não vale em busca`);
    const c = this.campo(campo);
    if (!c.via) return this.simples(c, op, valor, 'r');
    /* Atravessa a ligação. Negação vale para todos: "nenhum ligado é X". */
    const nega = { diferente: 'igual', naoContem: 'contem', vazio: 'naoVazio' }[op], x = `x${++this.n}`, k = `k${this.n}`, d = { ...c, id: campo.split('.')[1] };
    const liga = c.via.tipo === 'ref' ? `${k}.de=r.id AND ${k}.app=${this.v(this.app.id)} AND ${k}.campo=${this.v(c.via.id)} AND ${x}.id=${k}.para` : `${k}.para=r.id AND ${k}.app=${this.v(c.via.app)} AND ${k}.campo=${this.v(c.via.campo)} AND ${x}.id=${k}.de`;
    return `${nega ? 'NOT ' : ''}EXISTS(SELECT 1 FROM vinculos ${k} JOIN registros ${x} ON ${liga} WHERE ${this.acesso(x)} AND ${this.simples(d, nega || op, valor, x)})`;
  }
  simples(c, op, valor, a) {
    const t = c.tipo, usa = m => { if (vazio(valor) && valor !== 0) throw new Erro(`Preencha o valor do filtro em ${c.nome}`); return m(); };
    if (t === 'ref' || t === 'relacionados') {
      const lig = t === 'ref' ? `v.de=${a}.id AND v.campo=${this.v(c.id)}` : `v.para=${a}.id AND v.app=${this.v(c.app)} AND v.campo=${this.v(c.campo)}`, outro = t === 'ref' ? 'v.para' : 'v.de';
      const ex = extra => `EXISTS(SELECT 1 FROM vinculos v JOIN registros o ON o.id=${outro} WHERE ${lig} AND ${this.acesso('o')}${extra})`;
      if (op === 'naoVazio') return ex(''); if (op === 'vazio') return `NOT ${ex('')}`;
      if (op === 'igual' || op === 'diferente') return usa(() => `${op === 'diferente' ? 'NOT ' : ''}${ex(` AND o.id=ANY(${this.v(arr(valor).map(Number).filter(Number.isSafeInteger))}::bigint[])`)}`);
      throw new Erro(`"${OPERADORES[op]}" não vale para ${c.nome}`);
    }
    if (DATAS.includes(t)) {
      const d = this.data(c, a), q = x => { const n = new Date(x); if (Number.isNaN(+n)) throw new Erro(`Data inválida em ${c.nome}`); return `${this.v(n.toISOString())}::timestamptz`; }, em = dias => { const n = Number(dias); if (!Number.isFinite(n) || Math.abs(n) > 36500) throw new Erro(`Número de dias inválido em ${c.nome}`); return `${this.v(new Date(this.w.agora + n * 864e5).toISOString())}::timestamptz`; };
      switch (op) {
        case 'vazio': return `${d} IS NULL`; case 'naoVazio': return `${d} IS NOT NULL`; case 'antesDeAgora': return `${d} < ${em(0)}`;
        case 'ultimosDias': return usa(() => `${d} BETWEEN ${em(-valor)} AND ${em(0)}`); case 'proximosDias': return usa(() => `${d} BETWEEN ${em(0)} AND ${em(valor)}`);
        case 'maior': return usa(() => `${d} > ${q(valor)}`); case 'menor': return usa(() => `${d} < ${q(valor)}`); case 'entre': return usa(() => `${d} BETWEEN ${q(valor[0])} AND ${q(valor[1])}`);
      }
      throw new Erro(`"${OPERADORES[op]}" não vale para ${c.nome}`);
    }
    if (t === 'criador') { const ids = (op === 'usuarioAtual' ? this.u.identidades : arr(valor)).filter(x => /^u:\d+$/.test(x)).map(x => +x.slice(2)); return `${op === 'diferente' ? 'NOT ' : ''}${a}.criado_por=ANY(${this.v(ids)}::bigint[])`; }
    if (op === 'vazio') return ['codigo', 'estado'].includes(t) ? 'false' : `${a}.dados->'${c.id}' IS NULL`;
    if (op === 'naoVazio') return ['codigo', 'estado'].includes(t) ? 'true' : `${a}.dados->'${c.id}' IS NOT NULL`;
    if (t === 'numero' || t === 'codigo') {
      const e = this.numero(c, a), q = x => { const n = Number(String(x).replace(',', '.')); if (!Number.isFinite(n)) throw new Erro(`Número inválido em ${c.nome}`); return `${this.v(n)}::numeric`; };
      const s = { igual: '=', maior: '>', menor: '<' }[op];
      if (s) return usa(() => `${e} ${s} ${q(valor)}`); if (op === 'diferente') return usa(() => `${e} IS DISTINCT FROM ${q(valor)}`); if (op === 'entre') return usa(() => `${e} BETWEEN ${q(valor[0])} AND ${q(valor[1])}`);
      throw new Erro(`"${OPERADORES[op]}" não vale para ${c.nome}`);
    }
    if (['lista', 'usuarios'].includes(t)) {
      const vs = op === 'usuarioAtual' ? this.u.identidades : arr(valor).map(String);
      if (!['igual', 'diferente', 'usuarioAtual'].includes(op)) throw new Erro(`"${OPERADORES[op]}" não vale para ${c.nome}`);
      if (!vs.length && op !== 'usuarioAtual') throw new Erro(`Preencha o valor do filtro em ${c.nome}`);
      return this.contem(c, vs, op === 'diferente', a);
    }
    if (['texto', 'ip', 'estado'].includes(t)) {
      const e = `lower(${this.texto(c, a)})`, s = String(arr(valor)[0] ?? '').toLowerCase();
      switch (op) {
        case 'igual': return usa(() => `${e} = ${this.v(s)}`); case 'diferente': return usa(() => `${e} IS DISTINCT FROM ${this.v(s)}`);
        case 'contem': return usa(() => `${e} LIKE ${this.v(curinga(s))}`); case 'naoContem': return usa(() => `coalesce(${e},'') NOT LIKE ${this.v(curinga(s))}`);
      }
    }
    throw new Erro(`"${OPERADORES[op]}" não vale para ${c.nome}`);
  }
  /* Usa @>, que o índice GIN atende. */
  contem(c, vs, nega, a) {
    /* Valor único: "diferente de" vira faixas (menor que, entre, maior que), que o índice de status atende sem varrer a tabela. */
    if (c.tipo === 'lista' && !c.multiplo) {
      const e = `(${a}.dados->'${c.id}'->>0)`, o = [...new Set(vs.slice(0, 300))].sort((x, y) => Buffer.compare(Buffer.from(x), Buffer.from(y))).map(x => this.v(x));
      if (!nega) return `${e}=ANY(ARRAY[${o.join(',')}]::text[])`;
      return `(${e} IS NULL OR ${e} < ${o[0]}${o.slice(1).map((x, i) => ` OR (${e} > ${o[i]} AND ${e} < ${x})`).join('')} OR ${e} > ${o.at(-1)})`;
    }
    const e = `(${vs.slice(0, 300).map(x => `${a}.dados @> ${this.v({ [c.id]: [x] })}`).join(' OR ') || 'false'})`; return nega ? `NOT ${e}` : e;
  }

  onde() {
    const p = [`r.app=${this.v(this.app.id)}`, this.acesso('r')], fs = arr(this.def.filtros);
    if (fs.length > 40) throw new Erro('Use no máximo 40 filtros');
    if (fs.length) { const s = fs.map(f => `(${this.condicao(f)})`), junta = a => (typeof a === 'number' ? s[a] : a[0] === 'NÃO' ? `(NOT ${junta(a[1])})` : `(${a.slice(1).map(junta).join(a[0] === 'E' ? ' AND ' : ' OR ')})`); let arv; try { arv = arvoreLogica(this.def.logica, fs.length); } catch (e) { throw new Erro(e.message); } p.push(junta(arv)); }
    if (this.def.ids) p.push(`r.id=ANY(${this.v(arr(this.def.ids).map(Number).filter(Number.isSafeInteger))}::bigint[])`);
    const t = this.def.texto?.trim().toLowerCase();
    if (t) { const m = new RegExp(`^(?:${this.app.prefixo.toLowerCase()}-)?(\\d{1,15})$`).exec(t); p.push(`(r.busca LIKE ${this.v(curinga(t))}${m ? ` OR r.seq=${this.v(+m[1])}` : ''})`); }
    return p.join(' AND ');
  }
  ordem() {
    const os = arr(this.def.ordem).slice(0, 5).map(o => {
      const c = this.campo(o.campo); if (c.via) throw new Erro('Ordene por um campo desta aplicação');
      const e = DATAS.includes(c.tipo) ? this.data(c) : ['numero', 'codigo'].includes(c.tipo) ? this.numero(c)
        : c.tipo === 'lista' ? `array_position(${this.v(c.opcoes.map(x => x.id))}::text[], r.dados->'${c.id}'->>0)`
          : c.tipo === 'usuarios' ? `(SELECT lower(y.nome) FROM usuarios y WHERE 'u:'||y.id=r.dados->'${c.id}'->>0)`
            : c.tipo === 'ref' ? `(SELECT lower(min(o.titulo)) FROM vinculos v JOIN registros o ON o.id=v.para WHERE v.de=r.id AND v.campo=${this.v(c.id)} AND ${this.acesso('o')})` : `lower(${this.texto(c)})`;
      return `${e} ${o.desc ? 'DESC' : 'ASC'} NULLS LAST`;
    });
    return [...os, 'r.id DESC'].join(', ');
  }
  /* repete: a linha pode aparecer mais de uma vez por causa do desdobramento de um eixo. */
  estatistica(repete) {
    const e = this.def.estatistica;
    if (!e || e.op === 'contar') return repete ? 'count(DISTINCT r.id)::float8' : 'count(*)::float8';
    const c = this.campo(e.campo); if (c.via || c.tipo !== 'numero') throw new Erro('A estatística precisa de um campo numérico');
    const n = this.numero(c), f = { soma: `sum(${n})`, media: `avg(${n})`, min: `min(${n})`, max: `max(${n})`, mediana: `percentile_cont(0.5) WITHIN GROUP (ORDER BY ${n})` }[e.op];
    if (!f) throw new Erro('Estatística desconhecida');
    return `round((${f})::numeric,2)::float8`;
  }
  /* Eixo de agrupamento: expressão e, se for lista, o desdobramento em linhas. */
  eixo(g, i) {
    const c = this.campo(g.campo);
    /* Campo do registro ligado, como o estado da instalação. Só entra o que a pessoa pode ver. */
    if (c.via) { if (c.via.tipo !== 'ref' || !(c.tipo === 'texto' || (c.tipo === 'lista' && !c.multiplo))) throw new Erro(`Não dá para agrupar por ${c.nome}`); const d = { ...c, id: g.campo.split('.')[1] }; return { c, e: `g${i}.x`, j: ` LEFT JOIN LATERAL (SELECT DISTINCT ${c.tipo === 'lista' ? `(o.dados->'${d.id}'->>0)` : this.texto(d, 'o')} x FROM vinculos v JOIN registros o ON o.id=v.para WHERE v.de=r.id AND v.app=${this.v(this.app.id)} AND v.campo=${this.v(c.via.id)} AND ${this.acesso('o')}) g${i} ON true` }; }
    if (DATAS.includes(c.tipo)) { const parte = ESCALA[g.parte] ? g.parte : 'dia', l = `(${this.data(c)} AT TIME ZONE '${FUSO}')`; return { c, parte, e: `to_char(${parte === 'semana' ? `date_trunc('week',${l})` : l},'${ESCALA[parte]}')`, j: '' }; }
    if (c.tipo === 'lista' && !c.multiplo) return { c, e: `(r.dados->'${c.id}'->>0)`, j: '' };
    if (['lista', 'usuarios'].includes(c.tipo)) return { c, e: `g${i}.x`, j: ` LEFT JOIN LATERAL jsonb_array_elements_text(r.dados->'${c.id}') g${i}(x) ON true` };
    if (c.tipo === 'ref' || c.tipo === 'relacionados') { const r = c.tipo === 'ref' ? [`v.de=r.id AND v.campo=${this.v(c.id)}`, 'v.para'] : [`v.para=r.id AND v.app=${this.v(c.app)} AND v.campo=${this.v(c.campo)}`, 'v.de']; return { c, e: `g${i}.x`, j: ` LEFT JOIN LATERAL (SELECT ${r[1]}::text x FROM vinculos v JOIN registros o ON o.id=${r[1]} WHERE ${r[0]} AND ${this.acesso('o')}) g${i} ON true` }; }
    if (c.tipo === 'criador') return { c, e: `'u:'||r.criado_por`, j: '' };
    if (!['texto', 'numero', 'ip', 'estado'].includes(c.tipo)) throw new Erro(`Não dá para agrupar por ${c.nome}`);
    return { c, e: this.texto(c), j: '' };
  }
}
const curinga = s => `%${s.replace(/[\\%_]/g, '\\$&')}%`;

/* Preenche dias, semanas e meses sem registro, para a linha do tempo não mentir. */
function completar(ks, parte) {
  if (!['dia', 'semana', 'mes'].includes(parte) || ks.length < 2) return ks;
  const r = [], fim = ks.at(-1); let d = new Date(ks[0].length === 7 ? `${ks[0]}-01` : ks[0]);
  for (let i = 0; i < 400; i++) { const k = d.toISOString().slice(0, parte === 'mes' ? 7 : 10); r.push(k); if (k >= fim) break; if (parte === 'mes') d.setUTCMonth(d.getUTCMonth() + 1); else d = new Date(+d + (parte === 'dia' ? 1 : 7) * 864e5); }
  return r;
}

export async function executar(w, def, { pagina = 1, tamanho = 50, max = 200, total: contar = true } = {}) {
  const p = w.p;
  if (def.agrupar?.length) return agregar(w, def);
  if (def.exibicao === 'numero') { const q = new Consulta(w, def), e = q.estatistica(), l = await w.t.um(`SELECT ${e} v FROM registros r WHERE ${q.onde()}`, q.par); return { tipo: 'numero', valor: l.v }; }
  const q = new Consulta(w, def), app = q.app, colunas = (def.colunas?.length ? def.colunas : (app.lista || [app.chave]).filter(k => p.leCaminho(w.u, app, k))).slice(0, max > 200 ? 200 : 40).map(k => q.campo(k));
  tamanho = Math.min(Math.max(1, Math.floor(tamanho) || 50), def.exibicao === 'mapa' ? Math.max(max, 1000) : max); pagina = Math.max(1, Math.floor(pagina) || 1);
  const onde = q.onde(), nPar = q.par.length, ordem = q.ordem();
  const [t, ls] = await Promise.all([contar ? w.t.um(`SELECT count(*) n FROM registros r WHERE ${onde}`, q.par.slice(0, nPar)) : { n: null },
    w.t.q(`SELECT r.id,r.app,r.seq,r.versao,r.titulo,r.dados,r.criado,r.criado_por,r.atualizado,r.leitores FROM registros r WHERE ${onde} ORDER BY ${ordem} LIMIT ${tamanho} OFFSET ${(pagina - 1) * tamanho}`, q.par)]);
  const linhas = ls.map(l => ({ id: l.id, app: l.app, seq: l.seq, versao: l.versao, v: l.dados, criado: l.criado, criadoPor: l.criado_por, atualizado: l.atualizado }));
  /* Ligações de todas as linhas em uma consulta por coluna. */
  const rel = new Map(), vias = new Map();
  for (const c of colunas) { const v = c.via || (['ref', 'relacionados'].includes(c.tipo) ? c : null); if (v) (vias.get(v.id) || vias.set(v.id, { v, campos: [] }).get(v.id)).campos.push(c); }
  for (const { v, campos } of vias.values()) {
    const ref = v.tipo === 'ref', alvo = p.app(ref ? v.alvo : v.app);
    const xs = await w.t.q(`SELECT k.${ref ? 'de' : 'para'} dono,x.id,x.app,x.seq,x.versao,x.titulo,x.criado,x.criado_por,x.atualizado,x.leitores,${campos.some(c => c.via) ? 'x.dados' : "'{}'::jsonb dados"} FROM vinculos k JOIN registros x ON x.id=k.${ref ? 'para' : 'de'} WHERE k.${ref ? 'de' : 'para'}=ANY($1) AND k.app=$2 AND k.campo=$3 ORDER BY x.id LIMIT 20000`, [linhas.map(l => l.id), ref ? app.id : v.app, ref ? v.id : v.campo]);
    for (const x of xs) if (p.ve(w.u, x)) { const k = `${x.dono}|${v.id}`; (rel.get(k) || rel.set(k, []).get(k)).push({ ...x, alvo, v: x.dados, criadoPor: x.criado_por }); }
  }
  const celula = (l, c) => {
    const via = c.via || (['ref', 'relacionados'].includes(c.tipo) ? c : null);
    if (!via) { const v = w.valor(l, c.id); return { v: ['texto', 'subform', 'matriz', 'anexo', 'imagem'].includes(c.tipo) ? undefined : v, t: c.tipo === 'codigo' ? p.codigo(l) : p.legivel(c, v, { curto: max <= 200 }) }; }
    const xs = rel.get(`${l.id}|${via.id}`) || [];
    if (!c.via) return { v: xs.slice(0, 20).map(x => x.id), t: xs.slice(0, max > 200 ? 1000 : 6).map(x => p.tituloPara(w.u, x)).join(', ') + (max <= 200 && xs.length > 6 ? ` e mais ${xs.length - 6}` : '') };
    const d = { ...c, id: c.id.split('.')[1] }; return { v: xs.length === 1 ? w.valor(xs[0], d.id) : undefined, t: xs.map(x => p.legivel(d, w.valor(x, d.id), { curto: true })).filter(Boolean).join(', ') };
  };
  return { tipo: 'lista', total: t.n, pagina, tamanho, colunas: colunas.map(c => ({ id: c.id, nome: c.nome, tipo: c.tipo, opcoes: c.opcoes?.map(({ id, nome, cor }) => ({ id, nome, cor })) })), linhas: linhas.map(l => ({ id: l.id, codigo: p.codigo(l), celulas: colunas.map(c => celula(l, c)) })) };
}
async function agregar(w, def) {
  const p = w.p, q = new Consulta(w, def), gs = def.agrupar.slice(0, 2).map((g, i) => ({ ...g, ...q.eixo(g, i) })), repete = gs.some(g => g.j), est = q.estatistica(repete), onde = q.onde(), soma = !repete && (def.estatistica?.op ?? 'contar') === 'contar';
  const [ls, tot] = await Promise.all([w.t.q(`SELECT ${gs.map((g, i) => `coalesce(${g.e},'') c${i}`).join(',')}, ${est} v FROM registros r${gs.map(g => g.j).join('')} WHERE ${onde} GROUP BY ${gs.map((_, i) => i + 1).join(',')} ORDER BY v DESC NULLS LAST LIMIT 4000`, q.par),
    (async () => { if (soma) return null; const k = new Consulta(w, { ...def, agrupar: [] }), o = k.onde(); return w.t.um(`SELECT count(*) n FROM registros r WHERE ${o}`, k.par); })()]);
  const total = soma && ls.length < 4000 ? ls.reduce((n, l) => n + l.v, 0) : tot?.n ?? null;
  const eixo = async (g, i, max) => {
    const s = new Map(); for (const l of ls) s.set(l[`c${i}`], (s.get(l[`c${i}`]) || 0) + (l.v || 0));
    let ks = [...s.keys()];
    if (g.c.tipo === 'lista') ks = [...g.c.opcoes.map(o => o.id).filter(k => s.has(k)), ...(s.has('') ? [''] : [])];
    else if (DATAS.includes(g.c.tipo)) ks = completar(ks.filter(Boolean).sort(), g.parte);
    else ks.sort((a, b) => s.get(b) - s.get(a));
    ks = ks.slice(0, max);
    const tit = ['ref', 'relacionados'].includes(g.c.tipo) ? await w.titulos(ks.map(Number)) : null;
    return ks.map(k => ({ id: k, nome: k === '' ? '(vazio)' : tit ? tit.get(+k) || '(restrito)' : ['lista', 'usuarios', 'criador'].includes(g.c.tipo) ? p.legivel(g.c, [k]) : k, cor: g.c.opcoes?.find(o => o.id === k)?.cor }));
  };
  const [a, b] = gs, ca = await eixo(a, 0, 400), cb = b ? await eixo(b, 1, 40) : null, m = new Map(ls.map(l => [JSON.stringify([l.c0, l.c1 ?? '']), l.v]));
  const val = (x, y) => m.get(JSON.stringify([x, y])) ?? (def.estatistica && !['contar', 'soma'].includes(def.estatistica.op) ? null : 0), dim = g => ({ campo: g.campo, nome: g.c.nome, tipo: g.c.tipo, parte: g.parte });
  return { tipo: 'estatistica', total, eixo: dim(a), categorias: ca, segundo: b ? dim(b) : null, series: cb ? cb.map(y => ({ ...y, valores: ca.map(x => val(x.id, y.id)) })) : [{ id: '', nome: def.estatistica?.campo ? q.campo(def.estatistica.campo).nome : 'Registros', valores: ca.map(x => val(x.id, '')) }] };
}
/* Uma consulta só para todas as aplicações que a pessoa lê. */
export async function buscaGlobal(w, texto, max = 40) {
  const p = w.p, t = String(texto).trim().toLowerCase(), apps = [...p.apps.values()].filter(a => a.tipo !== 'subformulario' && p.pode(w.u, a.id, 'R'));
  if (t.length < 2 || !apps.length) return [];
  const m = /^([a-z][a-z0-9]{1,5})-(\d{1,15})$/.exec(t), exata = m && apps.find(a => a.prefixo.toLowerCase() === m[1]), ac = w.u.admin ? '' : ' AND (leitores IS NULL OR leitores && $3::text[])', pa = w.u.admin ? [] : [w.u.identidades];
  const ls = [...(exata ? await w.t.q(`SELECT id,app,seq,titulo,leitores FROM registros WHERE app=$1 AND seq=$2${ac}`, [exata.id, +m[2], ...pa]) : []),
    ...await w.t.q(`SELECT id,app,seq,titulo,leitores FROM registros WHERE app=ANY($1) AND busca LIKE $2${ac} ORDER BY id DESC LIMIT ${max}`, [apps.map(a => a.id), curinga(t), ...pa])];
  return [...new Map(ls.map(r => [r.id, r])).values()].slice(0, max).map(r => ({ id: r.id, app: r.app, aplicacao: p.app(r.app).nome, codigo: p.codigo(r), titulo: p.tituloPara(w.u, r) }));
}
