import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { inflateRawSync } from 'node:zlib';
import { ambiente } from './apoio.js';
import { assercao, assinar, certificado, metadados, resposta } from './apoio-externo.js';
import { lerMetadados } from '../servidor/saml.js';

const SP = 'http://127.0.0.1/api/saml', EMISSOR = 'http://idp.exemplo.invalid', idp = certificado(), outro = certificado();
let A, B, web; before(async () => {
  web = http.createServer((q, r) => r.end(metadados(EMISSOR, idp.cert, 'http://127.0.0.1:1/entrar'))); await new Promise(r => web.listen(0, '127.0.0.1', r));
  A = await ambiente({ http: true, nos: 2, env: { URL_PUBLICA: 'http://127.0.0.1', SAML_METADADOS: `http://127.0.0.1:${web.address().port}/`, SAML_NOME: 'Órgão' } }); B = A.no.base;
}); after(async () => { web?.close(); await A?.fim(); });

const ir = async () => { const r = await fetch(`${B}/api/saml/ir`, { redirect: 'manual' }), u = new URL(r.headers.get('location')), xml = inflateRawSync(Buffer.from(u.searchParams.get('SAMLRequest'), 'base64')).toString(); return { pedido: / ID="([^"]+)"/.exec(xml)[1], cookie: r.headers.get('set-cookie').split(';')[0], xml }; };
const volta = (xml, base = B) => fetch(`${base}/api/saml/volta`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ SAMLResponse: Buffer.from(xml).toString('base64') }) }).then(r => r.headers.get('location'));
const fim = async (l, cookie, base = B) => { const r = await fetch(`${base}${l}`, { redirect: 'manual', headers: { cookie } }); return (r.status === 200 && (r.headers.get('set-cookie') || '').split(';')[0]) || null; };
const boa = (pedido, o = {}) => { const d = { emissor: EMISSOR, sp: SP, pedido }; return resposta(assinar(assercao({ ...d, ...o }), idp.chave), d); };

test('SAML: entra, começando em um nó e terminando em outro', async () => {
  const i = await ir(), l = await volta(boa(i.pedido, { grupos: ['n1', 'administradores'] }), A.nos[1].base); assert.match(l, /^\/api\/saml\/fim\?b=/, l); const k = await fim(l, i.cookie); assert.ok(k);
  const e = (await (await fetch(`${B}/api/inicio`, { headers: { cookie: k } })).json()).eu; assert.deepEqual([e.nome, e.login, e.admin, e.grupos], ['Zoe Silva', 'zoe@exemplo.invalid', false, ['n1']]);
  assert.equal(await fim(l, i.cookie), null, 'bilhete vale uma vez'); const m = await (await fetch(`${B}/api/saml/metadados`)).text(); assert.match(m, /entityID="http:\/\/127\.0\.0\.1\/api\/saml"/); assert.match(m, /WantAssertionsSigned="true"/);
});
test('SAML: segunda entrada usa a mesma conta e segue o grupo do diretório', async () => {
  const i = await ir(); assert.ok(await fim(await volta(boa(i.pedido, { grupos: ['n2'] })), i.cookie)); const u = await A.banco.q("SELECT grupos FROM usuarios WHERE externo LIKE 'saml|%'"); assert.deepEqual(u, [{ grupos: ['n2'] }]);
  const j = await ir(); assert.equal(await fim(await volta(boa(j.pedido, { grupos: [] })), j.cookie), null, 'perdeu os grupos, perdeu o acesso');
});
test('SAML: resposta não serve em outro navegador nem se repete', async () => {
  const i = await ir(), x = await ir(), r = boa(i.pedido), l = await Promise.all([volta(r), volta(r, A.nos[1].base), volta(r)]), ok = l.filter(y => y.startsWith('/api')); assert.equal(ok.length, 1, 'só uma das três passa'); assert.equal(await fim(ok[0], x.cookie), null); assert.equal(await fim(ok[0], ''), null);
  assert.match(await volta(r), /^\/#\/entrar/);
});
test('SAML: recusa respostas forjadas', async () => {
  const at = { emissor: EMISSOR, sp: SP }, mau = 'gabi@exemplo.invalid', HM = 'http://www.w3.org/2000/09/xmldsig#hmac-sha1', casos = {
    'sem assinatura': d => resposta(assercao(d), d), 'assinada por outra chave': d => resposta(assinar(assercao(d), outro.chave), d), 'conteúdo trocado': d => resposta(assinar(assercao(d), idp.chave), d).replace('zoe@', 'gabi@'), 'grupo trocado': d => resposta(assinar(assercao(d), idp.chave), d).replace('>n1<', '>gestao_soc<'),
    'falsa antes da verdadeira': d => resposta(assercao({ ...d, quem: mau, id: '_f' }) + assinar(assercao(d), idp.chave), d), 'falsa depois': d => resposta(assinar(assercao(d), idp.chave) + assercao({ ...d, quem: mau, id: '_f' }), d), 'verdadeira escondida em extensão': d => resposta(assercao({ ...d, quem: mau, id: '_f' }), { ...d, antes: `<samlp:Extensions>${assinar(assercao(d), idp.chave)}</samlp:Extensions>` }),
    'verdadeira dentro da falsa': d => resposta(assercao({ ...d, quem: mau, id: '_f' }).replace('</saml:Assertion>', `<saml:Advice>${assinar(assercao(d), idp.chave)}</saml:Advice></saml:Assertion>`), d), 'mesmo ID': d => resposta(assercao({ ...d, quem: mau, id: '_a1' }), { ...d, antes: `<samlp:Extensions><x ID="_a1"/></samlp:Extensions>` }),
    'assinatura movida para a falsa': d => { const a = assinar(assercao(d), idp.chave), s = /<Signature[\s\S]*<\/Signature>/.exec(a)[0]; return resposta(assercao({ ...d, quem: mau, id: '_f' }).replace('</saml:Issuer>', `</saml:Issuer>${s.replace('</Signature>', `<Object>${a.replace(s, '')}</Object></Signature>`)}`), d); },
    'comentário no nome': d => resposta(assinar(assercao({ ...d, quem: `${mau}.outro.invalid` }), idp.chave), d).replace(`${mau}.outro`, `${mau}<!---->.outro`), 'SHA-1': d => resposta(assinar(assercao(d), idp.chave, { alg: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1', resumo: 'http://www.w3.org/2000/09/xmldsig#sha1' }), d), 'HMAC com o certificado': d => resposta(assinar(assercao(d), idp.cert, { alg: HM }), d),
    'DOCTYPE': d => `<!DOCTYPE x [<!ENTITY e "a">]>${boa(d.pedido)}`, 'outro destino': d => boa(d.pedido, { publico: 'http://outro.invalid' }), 'vencida': d => boa(d.pedido, { inicio: -900, fim: -300 }), 'do futuro': d => boa(d.pedido, { inicio: 600, fim: 900 }), 'outro emissor': d => resposta(assinar(assercao({ ...d, emissor: 'http://mau.invalid' }), idp.chave), d), 'pedido inventado': () => boa('_inventado'), 'nome passageiro': d => boa(d.pedido, { formato: 'urn:oasis:names:tc:SAML:2.0:nameid-format:transient' }), 'falha do provedor': d => resposta('', { ...d, status: 'Responder' }), 'lixo': () => 'não é xml', 'sem pedido na asserção': d => resposta(assinar(assercao(d).replace(/ InResponseTo="[^"]*"/, ''), idp.chave), d),
  };
  for (const [n, f] of Object.entries(casos)) { const i = await ir(), l = await volta(f({ ...at, pedido: i.pedido }), A.nos[Object.keys(casos).indexOf(n) % 2].base); assert.match(l, /^\/#\/entrar\//, `passou: ${n}`); assert.ok(!decodeURIComponent(l).includes('Muitas tentativas'), n); }
  assert.equal((await A.banco.q("SELECT 1 FROM usuarios WHERE externo LIKE 'saml|%'")).length, 1);
});
test('SAML: metadados ruins são recusados', () => { assert.throws(() => lerMetadados('<a/>')); assert.throws(() => lerMetadados(metadados('e', idp.cert, 'http://mau.invalid/x')), /HTTPS/); assert.throws(() => lerMetadados(metadados('e', '', 'https://x.invalid'))); });
