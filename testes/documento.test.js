import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { ambiente, cliente } from './apoio.js';
import { abrirModelo, exemplo, gravarXml, lerXml } from '../motor/documento.js';
import { abrirZip, zip } from '../motor/zip.js';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', CT = 'application/vnd.openxmlformats-officedocument.wordprocessingml', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const P = (...ts) => `<w:p>${ts.map(t => (t.startsWith('<') ? t : `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`)).join('')}</w:p>`, TR = (...cs) => `<w:tr>${cs.map(c => `<w:tc>${P(c)}</w:tc>`).join('')}</w:tr>`;
const docx = (corpo, { tipos = '', rels = '', mais = [], principal = 'document' } = {}) => zip([['[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${CT}.${principal}.main+xml"/>${tipos}</Types>`], ['_rels/.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="${REL}/officeDocument" Target="word/document.xml"/></Relationships>`], ['word/_rels/document.xml.rels', `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`], ['word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${corpo}</w:body></w:document>`], ...mais]);
const parte = (b, n = 'word/document.xml') => abrirZip(b).get(n).dados.toString('utf8'), texto = b => parte(b).replace(/<\/w:p>|<w:br\/>/g, '\n').replace(/<[^>]+>/g, '');
const pega = async (c, m, r, x) => { const y = await c('POST', 'documentos', { modelo: m, ...x }); return y; };

let A, B, id, inc, inc2, tarefas; const bruto = async (login, m, r, corpo) => { const e = await fetch(`${B}/api/entrar`, { method: 'POST', headers: { 'x-panthera': '1' }, body: JSON.stringify({ login, senha: (await import('./apoio.js')).SENHA }) }), x = await fetch(`${B}/api/${r}`, { method: m, headers: { 'x-panthera': '1', cookie: e.headers.get('set-cookie').split(';')[0] }, body: corpo && JSON.stringify(corpo) }); return { s: x.status, b: Buffer.from(await x.arrayBuffer()), h: x.headers }; };
const grava = async (c, app, b, o = {}) => c('PUT', 'admin/modelos', { app, nome: 'Relatório de incidente', arquivo: b.toString('base64'), ...o });
before(async () => {
  A = await ambiente({ http: true }); B = A.no.base; ({ id } = A);
  [inc, inc2, tarefas] = await A.no.p.trabalhar(id.admin, async w => { const a = await w.salvar('incidentes', null, { titulo: 'Falha <b>&amp; "grave"\u0001', descricao: 'Linha 1\nLinha 2 [Código]', prioridade: ['alta'] }), b = await w.salvar('incidentes', null, { titulo: 'Segundo' }), ts = []; for (const nome of ['Isolar máquina', 'Trocar senha']) ts.push(await w.salvar('tarefas', null, { nome, incidente: [a.id] })); return [a, b, ts]; });
}); after(() => A?.fim());

test('XML: vai e volta igual, e recusa o que é perigoso', () => {
  const x = `<?xml version="1.0"?><a x="1" y='2'><b/>texto &amp; mais<c>d</c></a>`; assert.equal(gravarXml(lerXml(x)), x); for (const r of ['<!DOCTYPE a [<!ENTITY x "y">]><a/>', '<a><b></a></b>', '<a>', '</a>', '<a b=c/>', '<a'.repeat(9), '<a>'.repeat(400)]) assert.throws(() => lerXml(r), undefined, r.slice(0, 20));
  const t = Date.now(); assert.throws(() => lerXml(`<a ${'x="1" '.repeat(20000)}`)); assert.ok(Date.now() - t < 2000, 'não trava com texto montado para travar');
});
test('ZIP: vai e volta, e recusa arquivo danificado ou que incha', () => {
  const z = zip([['a.txt', 'olá'], ['b/c.txt', Buffer.alloc(3e6)]]), m = abrirZip(z); assert.equal(m.get('a.txt').dados.toString(), 'olá'); assert.deepEqual(abrirZip(zip([...m])).get('a.txt').dados, Buffer.from('olá')); assert.throws(() => abrirZip(z, { maxItem: 1e6 }), /grande demais/); const y = Buffer.from(z); y[40] ^= 255; assert.throws(() => abrirZip(y), /danificado/); assert.throws(() => abrirZip(Buffer.from('nada')), /ZIP/); assert.throws(() => abrirZip(zip([['../x', 'a']])), /inválido/);
  const mente = Buffer.from(z), i = mente.lastIndexOf(Buffer.from([0x50, 0x4b, 1, 2])); mente.writeUInt32LE(10, i + 24); assert.throws(() => abrirZip(mente), /danificado/);
});
test('modelo com macro, conteúdo de fora ou objeto embutido é recusado', () => {
  const r = (t, alvo, m = ' TargetMode="External"') => `<Relationship Id="r9" Type="${REL}/${t}" Target="${alvo}"${m}/>`;
  for (const [n, b] of [['macro', docx(P('[Código]'), { mais: [['word/vbaProject.bin', 'x']] })], ['docm', zip([['[Content_Types].xml', '<Types><Override PartName="/word/document.xml" ContentType="application/vnd.ms-word.document.macroEnabled.main+xml"/></Types>'], ['word/document.xml', '<a/>']])], ['imagem de fora', docx(P('[Código]'), { rels: r('image', 'http://mau.exemplo/x.png') })], ['link de arquivo', docx(P('[Código]'), { rels: r('hyperlink', 'file:///c:/x.exe') })], ['ole', docx(P('[Código]'), { mais: [['word/embeddings/oleObject1.bin', 'x']] })], ['dde', docx(`<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> DDE</w:instrText></w:r><w:r><w:instrText>AUTO c:\\x</w:instrText></w:r></w:p>`)], ['includetext', docx('<w:p><w:fldSimple w:instr=" INCLUDETEXT x "/></w:p>')], ['altchunk', docx('<w:altChunk r:id="r1"/>')], ['doctype', docx('', { mais: [['word/settings.xml', '<!DOCTYPE x><a/>']] })], ['doc antigo', Buffer.from('d0cf11e0a1b11ae1'.padEnd(80, '0'), 'hex')], ['texto', Buffer.from('oi')]]) assert.throws(() => abrirModelo(b), /Modelo recusado: [oa] /, n);
  const m = abrirModelo(docx(P('[Código]'), { principal: 'template', rels: r('hyperlink', 'https://exemplo.org'), mais: [['word/settings.xml', '<w:settings><w:attachedTemplate r:id="r1"/><w:mailMerge><w:query/></w:mailMerge><w:zoom/></w:settings>'], ['word/_rels/settings.xml.rels', `<Relationships>${r('attachedTemplate', 'file:///c:/Normal.dotm')}</Relationships>`]] })); assert.equal(m.muda.get('word/settings.xml'), '<w:settings><w:zoom/></w:settings>'); assert.equal(m.muda.get('word/_rels/settings.xml.rels'), '<Relationships/>'); assert.match(m.muda.get('[Content_Types].xml'), /document\.main/);
});
test('preenche campo quebrado, texto com linhas, tabela que se repete e nome que não existe', async () => {
  const c = await cliente(B, 'admin'), nome = A.no.p.app('incidentes'), tit = nome.por.get(nome.chave).nome, desc = nome.por.get('descricao').nome, tar = nome.campos.find(x => x.tipo === 'relacionados' && x.app === 'tarefas'), nt = A.no.p.app('tarefas').por.get('nome').nome;
  const b = docx(`${P('A ', '[Có', 'di', 'go] fim [', `${tit}] [Nada disso] [...]`)}${P(`[${desc}]`)}<w:tbl>${TR('Cabeça', 'x')}${TR(`[${tar.nome}: ${nt}]`, '[código]')}</w:tbl>${P(`Todas: [${tar.nome}: ${nt}]; [Gerado por]`)}<w:sectPr/>`);
  const g = await grava(c, 'incidentes', b); assert.equal(g.s, 200, JSON.stringify(g.j)); assert.deepEqual(g.j.sem.sort(), ['...', 'Nada disso']); assert.equal(g.j.cabecalho, false);
  const d = await bruto('admin', 'POST', 'documentos', { modelo: g.j.id, ids: [inc.id] }); assert.equal(d.s, 200, d.b.toString().slice(0, 200)); const x = parte(d.b), t = texto(d.b), cod = A.no.p.codigo(inc); lerXml(x);
  assert.ok(t.includes(`A ${cod} fim Falha &lt;b&gt;&amp;amp; &quot;grave&quot; [Nada disso] [...]`), t); assert.ok(t.includes('Linha 1\nLinha 2 [Código]'), 'valor do registro não vira campo'); assert.equal(x.match(/<w:tr>/g).length, 3); for (const n of ['Isolar máquina', 'Trocar senha']) assert.ok(t.includes(`${n}\n${cod}`), t); assert.match(t, /Todas: (Isolar máquina, Trocar senha|Trocar senha, Isolar máquina); Admin/); assert.match(d.h.get('content-disposition'), new RegExp(`${cod}-Relatorio-de-incidente.docx`));
  const v = await bruto('admin', 'POST', 'documentos', { modelo: g.j.id, ids: [inc2.id] }); assert.equal(parte(v.b).match(/<w:tr>/g).length, 2, 'sem tarefa, fica uma linha vazia');
  assert.equal((await c('GET', 'admin/auditoria')).j.linhas.find(l => l.acao === 'gerar documento')?.alvo.startsWith('INC') || (await c('GET', 'admin/auditoria')).j.linhas.some(l => l.acao === 'gerar documento'), true);
});
test('vários registros: juntos em seções, separados em ZIP, por busca, e cabeçalho que muda', async () => {
  const c = await cliente(B, 'admin'), img = '<w:p><w:r><w:drawing><wp:docPr id="1" name="x"/></w:drawing></w:r><w:bookmarkStart w:id="0" w:name="m"/></w:p>'.replace('<w:p>', '<w:p xmlns:wp="u">');
  const m = (await grava(c, 'incidentes', docx(`${P('[Código]')}${img}<w:sectPr><w:type w:val="continuous"/><w:pgSz w:w="1"/></w:sectPr>`), { nome: 'Vários' })).j, ids = [inc.id, inc2.id];
  const j = await bruto('admin', 'POST', 'documentos', { modelo: m.id, ids }), x = parte(j.b); assert.equal(x.match(/<w:sectPr>/g).length, 2); assert.equal(x.match(/w:type /g).length, 1, 'a cópia começa em página nova'); assert.equal(x.match(/bookmarkStart/g).length, 1); assert.equal(new Set(x.match(/docPr id="\d+"/g)).size, 2); assert.ok(x.indexOf(A.no.p.codigo(inc)) < x.indexOf(A.no.p.codigo(inc2))); assert.ok(x.endsWith('</w:sectPr></w:body></w:document>'));
  const s = abrirZip((await bruto('admin', 'POST', 'documentos', { modelo: m.id, ids, separados: true })).b); assert.equal(s.size, 2); for (const [n, o] of s) assert.ok(texto(o.dados).includes(n.split('-Va')[0]), n);
  const q = await bruto('admin', 'POST', 'documentos', { modelo: m.id, definicao: { app: 'incidentes', filtros: [{ campo: A.no.p.app('incidentes').chave, op: 'contem', valor: 'Segundo' }] } }); assert.ok(texto(q.b).includes(A.no.p.codigo(inc2))); assert.ok(!texto(q.b).includes(A.no.p.codigo(inc)));
  assert.equal((await pega(c, m.id, 0, { definicao: { app: 'tarefas' } })).s, 400); assert.equal((await pega(c, m.id, 0, { ids: [] })).s, 400); assert.equal((await pega(c, m.id, 0, { ids: [inc.id, tarefas[0].id] })).s, 404);
  const cab = (await grava(c, 'incidentes', docx(P('x'), { tipos: `<Override PartName="/word/header1.xml" ContentType="${CT}.header+xml"/>`, mais: [['word/header1.xml', `<w:hdr ${W}>${P('[Código]')}</w:hdr>`]] }), { nome: 'Cab' })).j; assert.equal(cab.cabecalho, true); assert.equal((await pega(c, cab.id, 0, { ids })).s, 400); assert.ok(parte((await bruto('admin', 'POST', 'documentos', { modelo: cab.id, ids: [inc.id] })).b, 'word/header1.xml').includes(A.no.p.codigo(inc)));
});
test('permissão: campo privado, registro alheio, grupo do modelo e quem cuida dos modelos', async () => {
  const c = await cliente(B, 'admin'), p = A.no.p, app = p.app('incidentes'), limpo = structuredClone(p.constructor.limpo(app)), alvo = limpo.campos.find(x => x.id === 'descricao'); alvo.privado = { ler: ['juridico'] }; const s = await c('PUT', 'admin/apps', limpo); assert.equal(s.s, 200, JSON.stringify(s.j));
  const ana = await p.trabalhar(id.ana, w => w.salvar('incidentes', null, { titulo: 'Da Ana' })); await p.atualizar();
  const m = (await grava(c, 'incidentes', docx(P(`[Código] [${alvo.nome}]`)), { nome: 'Priv' })).j, d = await bruto('ana', 'POST', 'documentos', { modelo: m.id, ids: [ana.id] }); assert.equal(d.s, 200, d.b.toString().slice(0, 200)); assert.ok(texto(d.b).includes('(restrito)'));
  const a = await cliente(B, 'ana'); assert.ok((await a('GET', 'inicio')).j.modelos.some(x => x.id === m.id)); const so = (await grava(c, 'incidentes', docx(P('[Código]')), { nome: 'Só jurídico', grupos: ['juridico'] })).j; assert.ok(!(await a('GET', 'inicio')).j.modelos.some(x => x.id === so.id)); assert.equal((await pega(a, so.id, 0, { ids: [ana.id] })).s, 404);
  for (const [x, r, k] of [['GET', 'admin/modelos'], ['PUT', 'admin/modelos', { app: 'incidentes', nome: 'x' }], ['DELETE', `admin/modelos/${m.id}`], ['GET', `admin/modelos/${m.id}/arquivo`], ['GET', 'admin/modelos/incidentes/exemplo']]) assert.equal((await a(x, r, k)).s, 403, r); assert.equal((await fetch(`${B}/api/documentos`, { method: 'POST', headers: { 'x-panthera': '1' }, body: '{}' })).status, 401);
  assert.equal((await grava(c, 'incidentes', docx(P('sem campo')))).s, 400); assert.equal((await grava(c, 'incidentes', docx(P('[Código]'), { mais: [['word/vbaProject.bin', 'x']] }))).s, 400);
});
test('pacote leva o modelo; excluir apaga o arquivo do banco', async () => {
  const c = await cliente(B, 'admin'), pac = (await c('GET', 'admin/pacote')).j; assert.ok(pac.modelo.length >= 4); const n = async () => (await A.banco.um('SELECT count(*)::int n FROM modelos')).n, antes = await n();
  for (const m of pac.modelo) assert.equal((await c('DELETE', `admin/modelos/${m.id}`)).s, 200); assert.equal(await n(), 0); const r = await c('POST', 'admin/pacote', { formato: pac.formato, apps: [], modelo: pac.modelo }); assert.equal(r.j.instalado, true, JSON.stringify(r.j)); assert.equal(await n(), antes); assert.equal((await bruto('admin', 'GET', `admin/modelos/${pac.modelo[0].id}/arquivo`)).b.toString('base64'), pac.modelo[0].arquivo);
  const mau = await c('POST', 'admin/pacote', { formato: pac.formato, apps: [], modelo: [{ ...pac.modelo[0], arquivo: docx('', { mais: [['word/vbaProject.bin', 'x']] }).toString('base64') }] }); assert.ok(mau.j.erros.length && !mau.j.instalado);
});
/* Abre o resultado em um editor de verdade, quando ele existe na máquina. */
const OFFICE = [process.env.SOFFICE, '/usr/bin/soffice', 'C:/Program Files/LibreOffice/program/soffice.exe'].find(x => x && fs.existsSync(x));
test('o exemplo de cada aplicação abre no LibreOffice', { skip: !OFFICE && !process.env.EXIGIR_OFFICE && 'sem LibreOffice' }, async () => {
  assert.ok(OFFICE, 'o LibreOffice não foi encontrado'); const c = await cliente(B, 'admin'), u = A.no.p.ficha(id.admin), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'word-')); let n = 0;
  try {
    for (const app of A.no.p.apps.values()) if (app.tipo !== 'subformulario') { const b = exemplo(A.no.p, u, app); abrirModelo(b); if (app.id === 'incidentes') { const m = await grava(c, app.id, b, { nome: 'Exemplo' }); assert.deepEqual(m.j.sem, []); fs.writeFileSync(path.join(dir, 'juntos.docx'), (await bruto('admin', 'POST', 'documentos', { modelo: m.j.id, ids: [inc.id, inc2.id] })).b); } n++; }
    execFileSync(OFFICE, [`-env:UserInstallation=${pathToFileURL(path.join(dir, 'perfil')).href}`, '--headless', '--convert-to', 'txt:Text (encoded):UTF8', '--outdir', dir, path.join(dir, 'juntos.docx')], { timeout: 90000, stdio: 'ignore' }); const t = fs.readFileSync(path.join(dir, 'juntos.txt'), 'utf8'); assert.ok(n > 20); for (const x of [A.no.p.codigo(inc), A.no.p.codigo(inc2), 'Falha <b>&amp; "grave"', 'Isolar máquina', 'Trocar senha']) assert.ok(t.includes(x), x); assert.ok(!t.includes('[Código] '), 'nenhum campo sobrou'); if (process.env.GUARDAR_DOCX) fs.copyFileSync(path.join(dir, 'juntos.docx'), process.env.GUARDAR_DOCX);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }); }
});
