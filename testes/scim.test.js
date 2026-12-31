import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { ambiente, cliente, SENHA } from './apoio.js';
import { servidorLdap } from './apoio-externo.js';
import { filtro } from '../servidor/scim.js';

const TOKEN = randomBytes(24).toString('hex'), rede = randomBytes(9).toString('hex'), N = 'urn:ietf:params:scim:schemas:core:2.0:';
let A, B, ld; before(async () => {
  const p = (uid, id) => ({ dn: `uid=${uid},dc=x`, senha: rede, at: { uid, cn: uid, entryUUID: id, memberOf: ['CN=n2,DC=x'] } });
  ld = await servidorLdap([p('zoe', 'z-1'), p('ivo', 'i-1'), p('fora', 'f-1'), p('ana', 'a-1')]);
  A = await ambiente({ http: true, nos: 2, env: { SCIM_TOKEN: TOKEN, LDAP_URL: ld.url, LDAP_BASE: 'dc=x' } }); B = A.no.base;
}); after(async () => { await A?.fim(); await ld?.fechar(); });
const S = async (m, c, corpo, { token = TOKEN, no = 0 } = {}) => { const r = await fetch(`${A.nos[no].base}/scim/v2/${c}`, { method: m, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/scim+json' }, body: corpo && JSON.stringify(corpo) }), t = await r.text(); return { s: r.status, j: t ? JSON.parse(t) : null, h: r.headers }; };
const P = (...Operations) => ({ schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'], Operations }), cria = async (userName, o = {}) => (await S('POST', 'Users', { schemas: [`${N}User`], userName, ...o })).j, entra = async (login, senha = rede) => (await cliente(B))('POST', 'entrar', { login, senha });

test('sem token ou com token errado nada abre', async () => {
  for (const token of ['', 'x', TOKEN.slice(1)]) { const r = await S('GET', 'Users', undefined, { token }); assert.equal(r.s, 401); assert.equal(r.j.status, '401'); } const c = await cliente(B, 'admin'); assert.equal((await fetch(`${B}/scim/v2/Users`)).status, 401); assert.equal((await c('GET', 'inicio')).s, 200);
});
test('pessoa: cria, procura, altera e aparece no outro nó', async () => {
  const r = await S('POST', 'Users', { schemas: [`${N}User`], USERNAME: 'Zoe', externalId: 'e-zoe', name: { givenName: 'Zoe', familyName: 'Silva' }, emails: [{ value: 'zoe@exemplo.org', type: 'work', primary: true }], active: true, title: 'ignorado' }); assert.equal(r.s, 201); assert.equal(r.h.get('location'), r.j.meta.location); assert.equal(r.j.title, undefined);
  for (const f of ['userName eq "ZOE"', 'externalId eq "e-zoe"', 'emails.value eq "zoe@exemplo.org" and active eq true', `${N}User:userName eq "zoe"`]) assert.equal((await S('GET', `Users?filter=${encodeURIComponent(f)}`, undefined, { no: 1 })).j.Resources[0]?.id, r.j.id, f); assert.equal((await S('GET', `Users?filter=${encodeURIComponent('externalId eq "E-ZOE"')}`)).j.totalResults, 0);
  assert.equal((await S('POST', 'Users', { userName: 'zOE' })).s, 409); assert.equal((await S('GET', `Users?filter=${encodeURIComponent('userName co "z"')}`)).j.scimType, 'invalidFilter');
  const q = (await S('PATCH', `Users/${r.j.id}`, P({ op: 'Replace', path: 'name.familyName', value: 'Souza' }, { op: 'Add', path: 'emails[type eq "home"].value', value: 'z@casa.org' }, { op: 'replace', value: { displayName: 'Zoe S.', 'name.givenName': 'Zoé', [`urn:ietf:params:scim:schemas:extension:enterprise:2.0:User:department`]: 'x' } }))).j; assert.deepEqual([q.name, q.displayName, q.emails.length], [{ givenName: 'Zoé', familyName: 'Souza' }, 'Zoe S.', 2]);
  assert.equal((await A.banco.um("SELECT nome,email FROM usuarios WHERE login='Zoe'")).nome, 'Zoe S.');
});
test('PATCH inválido não muda nada', async () => {
  const u = await cria('invalido', { externalId: 'k' }), t = async (o, tipo) => { const r = await S('PATCH', `Users/${u.id}`, P({ op: 'replace', path: 'displayName', value: 'mudou' }, o)); assert.equal(r.s, 400, JSON.stringify(o)); assert.equal(r.j.scimType, tipo, JSON.stringify(o)); };
  await t({ op: 'replace', path: 'id', value: '1' }, 'mutability'); await t({ op: 'replace', path: 'groups', value: [] }, 'mutability'); await t({ op: 'remove' }, 'noTarget'); await t({ op: 'remove', path: 'userName' }, 'mutability'); await t({ op: 'remove', path: 'active' }, 'mutability'); await t({ op: 'replace', path: 'senha', value: 'x' }, 'invalidPath'); await t({ op: 'replace', path: 'grupos', value: ['administradores'] }, 'invalidPath'); await t({ op: 'replace', path: 'emails[type eq "work"].value', value: 'x' }, 'noTarget'); await t({ op: 'apagar', path: 'name' }, 'invalidSyntax'); await t({ op: 'replace', path: 'active', value: 'talvez' }, 'invalidValue'); await t({ op: 'replace', path: 'name[a', value: 1 }, 'invalidPath');
  for (const k of ['__proto__', 'constructor']) await t({ op: 'add', path: k, value: { x: 1 } }, 'invalidPath'); assert.equal(({}).x, undefined); assert.equal((await S('GET', `Users/${u.id}`)).j.displayName, undefined);
});
test('conta local e administradores ficam fora do alcance', async () => {
  assert.equal((await S('POST', 'Users', { userName: 'admin' })).s, 409); assert.equal((await S('POST', 'Users', { userName: 'ANA' })).s, 409); const u = await cria('renomeia'); assert.equal((await S('PATCH', `Users/${u.id}`, P({ op: 'replace', path: 'userName', value: 'admin' }))).s, 409);
  for (const m of ['GET', 'DELETE']) assert.equal((await S(m, `Users/${A.id.ana}`)).s, 404); assert.equal((await S('PATCH', `Users/${A.id.admin}`, P({ op: 'replace', path: 'active', value: false }))).s, 404);
  const adm = A.no.p.objeto('grupo', 'administradores').nome; for (const displayName of ['administradores', 'Administradores ', adm]) assert.equal((await S('POST', 'Groups', { displayName, members: [{ value: u.id }] })).s, 403, displayName);
  const g = (await S('POST', 'Groups', { displayName: 'Comum' })).j; assert.equal((await S('PATCH', `Groups/${g.id}`, P({ op: 'replace', path: 'displayName', value: adm }))).s, 403); assert.equal((await S('GET', 'Groups/administradores')).s, 404); assert.equal((await S('GET', 'Groups/n2')).s, 404, 'grupo não ligado não aparece');
  assert.equal((await S('PATCH', `Groups/${g.id}`, P({ op: 'add', path: 'members', value: [{ value: String(A.id.ana) }] }))).s, 400, 'conta local não entra por SCIM'); assert.equal((await entra('ana', SENHA)).s, 200);
});
test('grupo: liga ao daqui, põe e tira pessoas nos formatos dos provedores', async () => {
  const [a, b, c] = await Promise.all(['g1', 'g2', 'g3'].map(x => cria(x))), r = await S('POST', 'Groups', { displayName: 'N1', externalId: 'x-1', members: [{ value: a.id }] }); assert.equal(r.s, 201); assert.equal(r.j.id, 'n1'); const m = async () => ((await S('GET', 'Groups/n1')).j.members || []).map(x => x.value).sort(), z = l => l.map(x => x.id).sort(), ed = (...o) => S('PATCH', 'Groups/n1', P(...o));
  await ed({ op: 'Add', path: 'members', value: [{ value: b.id }, { value: c.id }] }); assert.deepEqual(await m(), z([a, b, c])); await ed({ op: 'remove', path: `members[value eq "${a.id}"]` }); assert.deepEqual(await m(), z([b, c])); await ed({ op: 'Remove', path: 'members', value: [{ value: b.id }] }); assert.deepEqual(await m(), z([c])); await ed({ op: 'replace', value: { id: 'n1', displayName: 'N1', members: [{ value: a.id }] } }); assert.deepEqual(await m(), z([a]));
  assert.deepEqual((await S('GET', `Users/${a.id}`)).j.groups.map(x => x.value), ['n1']); assert.equal((await S('GET', 'Groups?excludedAttributes=members')).j.Resources.find(x => x.id === 'n1').members, undefined); assert.equal((await S('PATCH', 'Groups/n1', P({ op: 'add', path: 'members', value: [{ value: '999999' }] }))).s, 400);
  assert.ok(A.no.p.usuarios.get(A.id.ana).grupos.includes('n1'), 'quem é local continua no grupo'); assert.equal((await S('POST', 'Groups', { displayName: 'n1' })).s, 409);
  const ad = await cliente(B, 'admin'); await ad('PUT', 'admin/grupos', { id: 'n1', nome: 'SOC', diretorio: 'n1' }); assert.equal((await S('GET', 'Groups/n1')).j.displayName, 'N1', 'alterar na tela não desfaz a ligação');
  await S('DELETE', 'Groups/n1'); assert.equal((await S('GET', 'Groups/n1')).s, 404); assert.ok(A.no.p.objeto('grupo', 'n1')); assert.deepEqual((await A.banco.um('SELECT grupos FROM usuarios WHERE id=$1', [a.id])).grupos, []);
});
test('entra só quem o provedor criou, com os grupos do SCIM, e sai na hora', async () => {
  assert.equal((await entra('fora')).s, 403, 'está no diretório, mas não foi criado'); const u = await cria('ivo', { externalId: 'e-ivo' }); assert.equal((await entra('ivo')).s, 403, 'sem grupo'); assert.equal((await entra('ivo', 'errada')).s, 401); const g = (await S('POST', 'Groups', { displayName: 'coordenacao', members: [{ value: u.id }] })).j;
  const c = await cliente(A.nos[1].base, 'ivo', rede), i = await c('GET', 'inicio'); assert.deepEqual(i.j.eu.grupos, [g.id], 'vale o grupo do SCIM, não o do diretório'); const tk = (await c('POST', 'tokens', { nome: 't', dias: 5 })).j.token; assert.ok(tk); const ad = await cliente(B, 'admin'); assert.equal((await ad('PUT', 'admin/usuarios', { id: +u.id, nome: 'Ivo', grupos: [g.id], novaSenha: true })).s, 400);
  assert.equal((await S('PATCH', `Users/${u.id}`, P({ op: 'Replace', path: 'active', value: 'False' }))).j.active, false); assert.equal((await c('GET', 'inicio')).s, 401); assert.equal((await A.banco.um('SELECT count(*)::int n FROM tokens WHERE usuario=$1', [u.id])).n, 0); assert.notEqual((await entra('ivo')).s, 200);
  assert.equal((await S('PUT', `Users/${u.id}`, { userName: 'ivo', externalId: 'e-ivo' })).j.active, false, 'PUT sem active não reativa'); await S('PATCH', `Users/${u.id}`, P({ op: 'replace', value: { active: true } })); assert.equal((await entra('ivo')).s, 200);
  await A.banco.q("UPDATE usuarios SET externo='ldap|antigo' WHERE id=$1", [u.id]); assert.equal((await entra('ivo')).s, 403, 'nome reaproveitado no diretório não herda a conta'); await A.banco.q("UPDATE usuarios SET externo='ldap|i-1' WHERE id=$1", [u.id]);
  assert.equal((await S('DELETE', `Users/${u.id}`)).s, 204); assert.equal((await S('GET', `Users/${u.id}`)).s, 404); assert.equal((await S('DELETE', `Users/${u.id}`)).s, 404); assert.notEqual((await entra('ivo')).s, 200); assert.ok(await A.banco.um('SELECT 1 FROM usuarios WHERE id=$1', [u.id]), 'histórico preservado');
  const outra = await cria('ivo', { externalId: 'e-outro' }); assert.notEqual(outra.id, u.id, 'outra pessoa com o mesmo nome é outra conta'); assert.equal((await cria('ivo.velho', { externalId: 'e-ivo' })).id, u.id, 'mesma pessoa recupera a conta'); assert.deepEqual((await S('GET', `Users/${u.id}`)).j.groups, undefined);
});
test('pedidos ao mesmo tempo em nós diferentes não duplicam nem perdem gente', async () => {
  const r = await Promise.all(Array.from({ length: 8 }, (_, i) => S('POST', 'Users', { userName: 'paralelo' }, { no: i % 2 }))); assert.deepEqual(r.map(x => x.s).sort(), [201, ...Array(7).fill(409)]); const us = await Promise.all(Array.from({ length: 12 }, (_, i) => cria(`p${i}`))), g = (await S('POST', 'Groups', { displayName: 'Paralelo' })).j;
  await Promise.all(us.map((u, i) => S('PATCH', `Groups/${g.id}`, P({ op: 'add', path: 'members', value: [{ value: u.id }] }), { no: i % 2 }))); assert.equal((await S('GET', `Groups/${g.id}`)).j.members.length, 12); const pg = (await S('GET', 'Users?startIndex=2&count=3')).j; assert.deepEqual([pg.startIndex, pg.itemsPerPage, pg.Resources.length], [2, 3, 3]);
  const b = async o => (await S('POST', '.search', o)).j, ns = (await b({ count: 0 })).totalResults, pess = (await b({ filter: 'userName eq "P3"', attributes: ['userName'] })).Resources; assert.deepEqual(pess.map(x => x.userName), ['p3']); const ultimos = (await b({ startIndex: ns - 1, count: 5 })).Resources; assert.equal(ultimos.length, 2); assert.equal(ultimos[1].meta.resourceType, 'Group');
});
test('auditoria registra e o filtro não vira SQL', async () => {
  assert.ok((await A.banco.um("SELECT count(*)::int n FROM auditoria WHERE acao LIKE 'SCIM: %'")).n > 10); assert.deepEqual(filtro('a eq "x\\" or 1=1" and b eq TRUE'), [['a', 'x" or 1=1'], ['b', true]]); for (const f of ["userName eq 'x'", 'userName eq "x" or active eq true', 'x eq "1"; drop', '', 'userName eq "x" and']) assert.throws(() => filtro(f)); assert.equal((await S('GET', `Users?filter=${encodeURIComponent(`userName eq "' OR 1=1--"`)}`)).j.totalResults, 0);
});
