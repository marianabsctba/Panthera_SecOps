/* Mala direta em Word: confere o modelo .docx, acha os campos [Assim] e preenche. Sem dependência. */
import { Erro, arr } from './plataforma.js';
import { abrirZip, zip } from './zip.js';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml', MAX_XML = 6e6, MAX_SAIDA = 60e6, MAX_LINHAS = 1000;
export const TIPO_DOCX = `${DOCX}.document`, MAX_MODELO = 5e6;
const escapar = s => String(s ?? '').replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }, abrir = s => s.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (m, h, d, n) => { if (n) return ENT[n.toLowerCase()]; const c = h ? parseInt(h, 16) : +d; return c <= 0x10ffff ? String.fromCodePoint(c) : ''; });
const chave = s => s.replace(/[\s\u00a0]+/g, ' ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').trim().toLowerCase().normalize('NFC');

/* ---------- XML ---------- */
/* Árvore simples: texto fica escapado como veio; nó é { n: nome, a: atributos, f: filhos }. */
export function lerXml(t) {
  if (t.length > MAX_XML) throw new Error('o texto do modelo é grande demais');
  const raiz = { n: '', a: '', f: [] }, pilha = [raiz], re = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|([^<]+)|[\s\S]/g; let topo = '';
  for (const m of t.replace(/^\uFEFF/, '').matchAll(re)) {
    const pai = pilha.at(-1);
    if (m[3]) { const no = { n: m[3], a: m[4], f: [] }; pai.f.push(no); if (!m[5]) { pilha.push(no); if (pilha.length > 300) throw new Error('o modelo tem níveis demais'); } }
    else if (m[2]) { if (pai.n !== m[2] || pilha.length < 2) throw new Error('o XML do modelo está quebrado'); pilha.pop(); }
    else if (m[6] !== undefined) pai.f.push(m[6]); else if (m[1] !== undefined) pai.f.push(escapar(m[1]));
    else if (m[0].startsWith('<?')) { if (pilha.length === 1 && !topo) topo = m[0]; } else if (!m[0].startsWith('<!--')) throw new Error('o XML do modelo não é aceito');
  }
  if (pilha.length !== 1) throw new Error('o XML do modelo está quebrado'); raiz.topo = topo; return raiz;
}
export const gravarXml = no => (typeof no === 'string' ? no : no.n ? (no.f.length ? `<${no.n}${no.a}>${no.f.map(gravarXml).join('')}</${no.n}>` : `<${no.n}${no.a}/>`) : (no.topo || '') + no.f.map(gravarXml).join(''));
const andar = (no, fn) => { if (typeof no === 'string') return; fn(no); no.f.forEach(x => andar(x, fn)); };
const achar = (no, n) => { for (const x of no.f) if (typeof x !== 'string') { if (x.n === n) return x; const y = achar(x, n); if (y) return y; } return null; };
const attr = (no, n) => { const m = new RegExp(`\\s${n}\\s*=\\s*("([^"]*)"|'([^']*)')`).exec(no.a); return m ? abrir(m[2] ?? m[3]) : undefined; };

/* ---------- campos no texto ---------- */
/* O Word quebra "[Nome]" em vários pedaços. Junta o parágrafo inteiro antes de procurar. */
function trechos(p) {
  const l = [], anda = no => { for (const x of no.f) { if (typeof x === 'string' || x.n === 'w:p') continue; if (x.n === 'w:t') l.push({ no: x, t: abrir(x.f.join('')) }); else if (['w:tab', 'w:br', 'w:cr'].includes(x.n)) l.push({ t: '\n' }); else anda(x); } }; anda(p);
  let i = 0; for (const x of l) { x.i = i; i += x.t.length; } return l;
}
const marcas = l => [...l.map(x => x.t).join('').matchAll(/\[([^[\]\n]{1,200})\]/g)].map(m => ({ i: m.index, f: m.index + m[0].length, nome: chave(m[1]), escrito: m[1].trim() }));
const daLinha = tr => { const s = [], anda = no => { for (const x of no.f) if (typeof x !== 'string' && x.n !== 'w:tr') { if (x.n === 'w:p') s.push(...marcas(trechos(x))); anda(x); } }; anda(tr); return s; };
const T = t => ({ n: 'w:t', a: ' xml:space="preserve"', f: [escapar(t)] }), quebras = t => String(t).replace(/\r\n?/g, '\n').split('\n').flatMap((x, i) => [...(i ? [{ n: 'w:br', a: '', f: [] }] : []), ...x.split('\t').flatMap((y, j) => [...(j ? [{ n: 'w:tab', a: '', f: [] }] : []), ...(y ? [T(y)] : [])])]);
function preencherParagrafo(p, valor) {
  const l = trechos(p), ms = marcas(l).map(m => ({ ...m, v: valor(m.nome) })).filter(m => m.v !== undefined); if (!ms.length) return null;
  const novos = new Map(); for (const x of l) { if (!x.no) continue; const f = x.i + x.t.length, meus = ms.filter(m => m.i < f && m.f > x.i); if (!meus.length) continue; const s = []; let k = x.i; for (const m of meus) { if (m.i > k) s.push(T(x.t.slice(k - x.i, m.i - x.i))); if (m.i >= x.i) s.push(...quebras(m.v)); k = Math.min(f, m.f); } if (k < f) s.push(T(x.t.slice(k - x.i))); novos.set(x.no, s); }
  return novos;
}
/* Devolve a árvore preenchida sem mexer na original. ctx: { valor(nome, item), grupo(nomes), itens(grupo) }. */
function preencher(no, ctx, item, novos) {
  if (typeof no === 'string') return [no]; if (novos?.has(no)) return novos.get(no);
  if (no.n === 'w:tr') { const g = ctx.grupo(daLinha(no).map(m => m.nome)); if (g && item?.grupo !== g) { const is = ctx.itens(g); return (is.length ? is : [null]).flatMap((x, i) => { const r = filhos(no, ctx, { grupo: g, x }, novos); return [i ? unico(r) : r]; }); } }
  if (no.n === 'w:p') { const m = preencherParagrafo(no, n => ctx.valor(n, item)); return [filhos(no, ctx, item, m || novos)]; }
  return [filhos(no, ctx, item, novos)];
}
const filhos = (no, ctx, item, novos) => { let mudou = false; const f = no.f.flatMap(x => { const r = preencher(x, ctx, item, novos); if (r.length !== 1 || r[0] !== x) mudou = true; return r; }); return mudou ? { ...no, f } : no; };
/* Cópia dentro do mesmo arquivo: identificadores não podem repetir. */
let serie = 1e6; const SOME = new Set(['w:bookmarkStart', 'w:bookmarkEnd', 'w:commentRangeStart', 'w:commentRangeEnd', 'w:commentReference']);
function unico(no) {
  if (typeof no === 'string') return no; let a = no.a.includes('w14:paraId') ? no.a.replace(/\sw14:(paraId|textId)="[^"]*"/g, '') : no.a; if (no.n === 'wp:docPr') { serie = serie > 2e9 ? 1e6 : serie + 1; a = a.replace(/\sid="[^"]*"/, ` id="${serie}"`); }
  return { ...no, a, f: no.f.filter(x => !SOME.has(x.n) && !(no.n === 'w:sdtPr' && x.n === 'w:id')).map(unico) };
}

/* ---------- modelo ---------- */
const PROIBIDO = [/vbaProject|vbaData/i, /activeX/i, /oleObject/i, /attachedToolbars/i], CAMPO_RUIM = /\b(DDE|DDEAUTO|INCLUDETEXT|INCLUDEPICTURE|INCLUDE|IMPORT|DATABASE|MACROBUTTON|LINK)\b/i;
/* Confere tudo o que o arquivo pode trazer de perigoso. Quem abre o documento confia em quem gerou. */
export function abrirModelo(b) {
  try {
    if (b.length > MAX_MODELO) throw new Error(`o arquivo passa de ${MAX_MODELO / 1e6} MB`); if (b.length < 22) throw new Error('o arquivo não é um documento do Word'); if (b.readUInt32BE(0) === 0xd0cf11e0) throw new Error('o arquivo tem senha ou é do formato .doc antigo; salve como .docx');
    const z = abrirZip(b), texto = n => z.get(n).dados.toString('utf8'), tipos = z.has('[Content_Types].xml') && lerXml(texto('[Content_Types].xml')); if (!tipos) throw new Error('o arquivo não é um documento do Word');
    if ([...z.keys()].some(n => PROIBIDO.some(r => r.test(n))) || /macroEnabled|vbaProject|oleObject|activeX/i.test(gravarXml(tipos))) throw new Error('o modelo tem macro ou objeto embutido; tire e salve como .docx');
    const partes = new Map(); let corpo; andar(tipos, x => { const t = attr(x, 'ContentType') || '', n = (attr(x, 'PartName') || '').replace(/^\//, ''); if (x.n !== 'Override' || !z.has(n)) return; if (t === `${DOCX}.document.main+xml` || t === `${DOCX}.template.main+xml`) corpo = n; else if ([`${DOCX}.header+xml`, `${DOCX}.footer+xml`, `${DOCX}.footnotes+xml`, `${DOCX}.endnotes+xml`].includes(t)) partes.set(n, null); });
    if (!corpo) throw new Error('o arquivo não é um documento do Word'); const muda = new Map([['[Content_Types].xml', gravarXml(tipos).replace(`${DOCX}.template.main+xml`, `${DOCX}.document.main+xml`)]]);
    for (const n of z.keys()) if (n.endsWith('.rels')) {
      const x = lerXml(texto(n)); let tirou = false; const limpa = no => { no.f = no.f.filter(r => { if (typeof r === 'string') return true; limpa(r); if (r.n.replace(/^.*:/, '') !== 'Relationship') return true; const t = attr(r, 'Type') || ''; if (/\/(attachedTemplate|mailMerge\w*)$/.test(t)) { tirou = true; return false; } if (/\/aFChunk$/.test(t)) throw new Error('o modelo traz outro arquivo embutido'); if ((attr(r, 'TargetMode') || '').toLowerCase() === 'external' && !(/\/hyperlink$/.test(t) && /^(https?:|mailto:)/i.test((attr(r, 'Target') || '').trim()))) throw new Error('o modelo busca conteúdo fora do arquivo; incorpore a imagem ou tire o vínculo'); return true; }); }; limpa(x); if (tirou) muda.set(n, gravarXml(x));
    }
    for (const n of z.keys()) if (/settings\.xml$/.test(n)) { const x = lerXml(texto(n)), l = no => { no.f = no.f.filter(r => typeof r === 'string' || !['w:attachedTemplate', 'w:mailMerge'].includes(r.n)); no.f.forEach(r => typeof r !== 'string' && l(r)); }; l(x); muda.set(n, gravarXml(x)); }
    for (const n of [corpo, ...partes.keys()]) { const x = lerXml(texto(n)); let ins = ''; andar(x, k => { if (k.n === 'w:fldSimple') ins += `\n${attr(k, 'w:instr') || ''}`; if (k.n === 'w:instrText') ins += abrir(k.f.join('')); if (k.n === 'w:fldChar') ins += '\n'; if (k.n === 'w:altChunk' || k.n === 'w:object') throw new Error('o modelo tem macro ou objeto embutido; tire e salve como .docx'); }); if (ins.split('\n').some(i => CAMPO_RUIM.test(i.trim().split(/\s/)[0]))) throw new Error('o modelo tem campo do Word que busca dado de fora'); partes.set(n, x); }
    if (!achar(partes.get(corpo), 'w:body')) throw new Error('o documento do Word está vazio'); return { z, corpo, partes, muda };
  } catch (e) { if (e instanceof Erro) throw e; throw new Erro(`Modelo recusado: ${e.message}`); }
}
const lista = m => { const s = new Map(), fora = new Set(); for (const [n, x] of m.partes) andar(x, k => { if (k.n === 'w:p') for (const c of marcas(trechos(k))) { s.set(c.nome, c.escrito); if (n !== m.corpo) fora.add(c.nome); } }); return { s, fora }; };

/* ---------- ligação com os registros ---------- */
const SISTEMA = new Set(['hoje', 'gerado por']);
/* "[Campo]" ou "[Ligação: Campo]", como "[Tarefas: Nome]". */
export function resolver(p, app, nome) {
  const k = chave(nome), acha = (a, x) => a?.campos.find(c => chave(c.nome) === x && c.tipo !== 'historico'), c = acha(app, k); if (c) return { c }; if (SISTEMA.has(k)) return { sistema: k };
  for (let i = k.indexOf(':'); i > 0; i = k.indexOf(':', i + 1)) { const via = acha(app, k.slice(0, i).trim()), alvo = via && ({ ref: via.alvo, relacionados: via.app, subform: via.sub }[via.tipo]), d = alvo && acha(p.apps.get(alvo), k.slice(i + 1).trim()); if (d) return { c: d, via, alvo }; } return null;
}
/* O que o modelo usa: campos reconhecidos, nomes que não existem e se o cabeçalho muda por registro. */
export function analisarModelo(p, app, b) {
  const m = abrirModelo(b), { s, fora } = lista(m), usa = [], sem = []; for (const [k, escrito] of s) (resolver(p, app, k) ? usa : sem).push(escrito);
  andar(m.partes.get(m.corpo), no => { if (no.n === 'w:tr' && new Set(daLinha(no).map(x => resolver(p, app, x.nome)?.via?.id).filter(Boolean)).size > 1) throw new Erro('Uma linha de tabela mistura duas listas diferentes. Use uma tabela para cada lista.'); });
  return { usa, sem, cabecalho: [...fora].some(k => resolver(p, app, k)?.c) };
}
async function contexto(w, r, nomes) {
  const { p, u } = w, app = p.app(r.app), rs = new Map([...nomes].map(n => [n, resolver(p, app, n)]).filter(([, x]) => x)), itens = new Map(), refs = [];
  for (const x of rs.values()) {
    if (x.c?.tipo === 'ref' && !x.via && p.leCampo(u, x.c)) refs.push(...arr(r.v[x.c.id])); const via = x.via || (x.c?.tipo === 'relacionados' ? x.c : null); if (!via || itens.has(via.id) || !p.leCampo(u, via)) continue;
    if (via.tipo === 'subform') { itens.set(via.id, arr(r.v[via.id]).map(v => ({ app: via.sub, v }))); continue; }
    const ids = via.tipo === 'ref' ? arr(r.v[via.id]) : await w.ligados(r.id, via.app, via.campo, MAX_LINHAS + 1); if (ids.length > MAX_LINHAS) throw new Erro(`${p.codigo(r)}: ${via.nome} tem mais de ${MAX_LINHAS} registros e não cabe em um documento`); itens.set(via.id, p.pode(u, via.alvo || via.app, 'R') ? await w.varios(ids) : []);
  }
  for (const x of rs.values()) if (x.via && x.c.tipo === 'ref' && p.leCampo(u, x.c)) for (const i of itens.get(x.via.id) || []) refs.push(...arr(i.v[x.c.id]));
  const relac = [...rs.values()].filter(x => !x.via && x.c?.tipo === 'relacionados').flatMap(x => (itens.get(x.c.id) || []).map(i => i.id)), titulos = await w.titulos([...refs, ...relac]);
  const mostra = (o, c) => (c.tipo === 'codigo' ? p.codigo(o) : p.legivel(c, c.tipo === 'permissao' ? o.leitores : c.tipo === 'relacionados' ? null : o.id ? w.valor(o, c.id) : o.v[c.id], { titulos }));
  const deItem = (x, i) => (i ? mostra(i, x.c) : ''), lido = x => p.leCampo(u, x.c) && (!x.via || (p.leCampo(u, x.via) && p.pode(u, x.alvo, 'R')));
  return {
    grupo: ns => { for (const n of ns) { const x = rs.get(n); if (x?.via) return x.via.id; } return null; }, itens: g => itens.get(g) || [],
    valor(n, item) { const x = rs.get(n); if (!x) return undefined; if (x.sistema) return x.sistema === 'hoje' ? new Date(w.agora).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : u.nome; if (!lido(x)) return '(restrito)'; if (x.via) return item?.grupo === x.via.id ? deItem(x, item.x) : (itens.get(x.via.id) || []).map(i => deItem(x, i)).filter(Boolean).join(', '); return x.c.tipo === 'relacionados' ? (itens.get(x.c.id) || []).map(i => titulos.get(i.id)).filter(Boolean).join(', ') : mostra(r, x.c); },
  };
}
const respira = () => new Promise(ok => setImmediate(ok));
const monta = (m, xmls) => zip([...m.z].map(([n, o]) => [n, xmls.get(n) ?? m.muda.get(n) ?? o]));
/* Um arquivo por registro. */
export async function* separados(w, b, rs) {
  const m = abrirModelo(b), nomes = lista(m).s.keys(), ns = [...nomes]; let total = 0;
  for (const r of rs) { const ctx = await contexto(w, r, ns), xmls = new Map(); for (const [n, x] of m.partes) { const t = gravarXml(filhos(x, ctx, null)); if ((total += t.length) > MAX_SAIDA) throw new Erro('O resultado ficou grande demais. Escolha menos registros.'); xmls.set(n, t); } yield { r, arquivo: monta(m, xmls) }; await respira(); }
}
/* Todos no mesmo arquivo, cada um em sua seção, como a mala direta do Word. */
export async function juntos(w, b, rs) {
  const m = abrirModelo(b), { s, fora } = lista(m), app = w.p.app(rs[0].app), ns = [...s.keys()], doc = m.partes.get(m.corpo), body = achar(doc, 'w:body'), kids = body.f.filter(x => typeof x !== 'string'), fim = kids.at(-1)?.n === 'w:sectPr' ? kids.pop() : { n: 'w:sectPr', a: '', f: [] };
  if (rs.length > 1 && [...fora].some(k => resolver(w.p, app, k)?.c)) throw new Erro('O cabeçalho ou o rodapé deste modelo muda a cada registro. Gere um arquivo por registro.');
  const base = { n: 'x', a: '', f: [...kids, fim] }, partes = [], xmls = new Map(); let total = 0;
  for (const [i, r] of rs.entries()) {
    const ctx = await contexto(w, r, ns); let x = filhos(base, ctx, null); if (i) x = novaPagina(unico(x)); const f = [...x.f], sec = f.pop(), t = (f.map(gravarXml).join('') || '<w:p/>') + (i < rs.length - 1 ? `<w:p><w:pPr>${gravarXml(sec)}</w:pPr></w:p>` : gravarXml(sec)); if ((total += t.length) > MAX_SAIDA) throw new Erro('O resultado ficou grande demais. Escolha menos registros.'); partes.push(t);
    if (!i) for (const [n, p] of m.partes) if (n !== m.corpo) xmls.set(n, gravarXml(filhos(p, ctx, null))); await respira();
  }
  const troca = no => (typeof no === 'string' ? no : no === body ? `<w:body${body.a}>${partes.join('')}</w:body>` : no.n ? `<${no.n}${no.a}>${no.f.map(troca).join('')}</${no.n}>` : (no.topo || '') + no.f.map(troca).join('')); xmls.set(m.corpo, troca(doc)); return monta(m, xmls);
}
/* A primeira seção de cada cópia começa em página nova. */
function novaPagina(x) { let feito = false; const v = no => { if (typeof no === 'string' || feito) return no; if (no.n === 'w:sectPr') { feito = true; return { ...no, f: no.f.filter(k => k.n !== 'w:type') }; } return { ...no, f: no.f.map(v) }; }; return v(x); }

/* ---------- modelo de exemplo ---------- */
/* Documento pronto com os campos da aplicação, para a pessoa mudar no Word. */
export function exemplo(p, u, app) {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', P = 'http://schemas.openxmlformats.org/package/2006', O = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', L = 9638;
  const r = (t, pr = '') => `<w:r>${pr && `<w:rPr>${pr}</w:rPr>`}<w:t xml:space="preserve">${escapar(t)}</w:t></w:r>`, par = (t, e = '', pr = '') => `<w:p>${e && `<w:pPr><w:pStyle w:val="${e}"/></w:pPr>`}${t ? r(t, pr) : ''}</w:p>`, cel = (l, t, pr, fundo) => `<w:tc><w:tcPr><w:tcW w:w="${l}" w:type="dxa"/>${fundo ? `<w:shd w:val="clear" w:color="auto" w:fill="${fundo}"/>` : ''}</w:tcPr>${par(t, '', pr)}</w:tc>`;
  const tab = (ls, linhas) => `<w:tbl><w:tblPr><w:tblStyle w:val="Grade"/><w:tblW w:w="${L}" w:type="dxa"/><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${ls.map(l => `<w:gridCol w:w="${l}"/>`).join('')}</w:tblGrid>${linhas.join('')}</w:tbl>`, N = '<w:b/>', bons = (a, max) => a.campos.filter(c => p.leCampo(u, c) && !/[[\]]/.test(c.nome) && !['historico', 'permissao', 'anexo', 'imagem'].includes(c.tipo)).slice(0, max), ch = app.por.get(app.chave), cs = bons(app, 200).filter(c => !['relacionados', 'subform', 'codigo'].includes(c.tipo) && c !== ch);
  const cod = app.campos.find(c => c.tipo === 'codigo'), listas = app.campos.filter(c => ['relacionados', 'subform'].includes(c.tipo) && p.leCampo(u, c) && !/[[\]]/.test(c.nome) && (c.tipo === 'subform' || p.pode(u, c.app, 'R'))).map(c => { const a = p.apps.get(c.app || c.sub), k = a && bons(a, 60).filter(x => !['relacionados', 'subform'].includes(x.tipo) && !x.longo && !(c.tipo === 'relacionados' && x.id === c.campo)), l = k && [...k.filter(x => (a.lista || []).includes(x.id)), ...k.filter(x => !(a.lista || []).includes(x.id))].slice(0, 4), t = l?.length && Math.floor(L / l.length); return t ? par(c.nome, 'Titulo2') + tab(l.map(() => t), [`<w:tr><w:trPr><w:tblHeader/></w:trPr>${l.map(x => cel(t, x.nome, N, 'F9D7EA')).join('')}</w:tr>`, `<w:tr>${l.map(x => cel(t, `[${c.nome}: ${x.nome}]`)).join('')}</w:tr>`]) + par('') : ''; }).join('');
  const corpo = `${par(`${app.singular || app.nome}${cod ? ` [${cod.nome}]` : ''}`, 'Titulo1')}${ch ? par(`[${ch.nome}]`, '', N) : ''}${cs.length ? tab([3000, L - 3000], cs.map(c => `<w:tr>${cel(3000, c.nome, N, 'F4F4F5')}${cel(L - 3000, `[${c.nome}]`)}</w:tr>`)) : ''}${par('')}${listas}${par('Gerado em [Hoje] por [Gerado por].')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr>`;
  const est = (id, nome, tam, cor) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${nome}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="100"/></w:pPr><w:rPr><w:b/><w:color w:val="${cor}"/><w:sz w:val="${tam}"/></w:rPr></w:style>`, borda = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(k => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="BFBFC6"/>`).join('');
  return zip([
    ['[Content_Types].xml', `${X}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${DOCX}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${DOCX}.styles+xml"/></Types>`],
    ['_rels/.rels', `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="r1" Type="${O}/officeDocument" Target="word/document.xml"/></Relationships>`],
    ['word/_rels/document.xml.rels', `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="r1" Type="${O}/styles" Target="styles.xml"/></Relationships>`],
    ['word/styles.xml', `${X}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${est('Titulo1', 'heading 1', 34, '8A2566')}${est('Titulo2', 'heading 2', 26, '8A2566')}<w:style w:type="table" w:styleId="Grade"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders>${borda}</w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`],
    ['word/document.xml', `${X}<w:document ${W}><w:body>${corpo}</w:body></w:document>`],
  ]);
}
