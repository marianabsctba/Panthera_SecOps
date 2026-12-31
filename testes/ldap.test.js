import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { ambiente, cliente, SENHA } from './apoio.js';
import { servidorLdap } from './apoio-externo.js';
import { Diretorio, escapar } from '../servidor/ldap.js';

const senhaRede = randomBytes(9).toString('hex'), conta = randomBytes(9).toString('hex');
let A, B, ld; before(async () => {
  const p = (dn, at, senha = senhaRede) => ({ dn, senha, at: { objectClass: 'person', ...at } });
  ld = await servidorLdap([p('cn=leitor,dc=x', { cn: 'leitor' }, conta), p('cn=Rui Reis,ou=p,dc=x', { sAMAccountName: 'rui', uid: 'rui', cn: 'Rui Reis', mail: 'rui@exemplo.invalid', entryUUID: 'u-1', memberOf: ['CN=SOC Nivel 1,OU=g,DC=x', 'CN=administradores,OU=g,DC=x'] }), p('cn=Sem,ou=p,dc=x', { uid: 'sem', cn: 'Sem', entryUUID: 'u-2' }), p('cn=Ana Falsa,ou=p,dc=x', { uid: 'ana', cn: 'Ana Falsa', entryUUID: 'u-3', memberOf: ['CN=n1,DC=x'] }), p('cn=G,ou=p,dc=x', { uid: 'gil', cn: 'Gil', entryUUID: 'u-4' }), p('cn=d1,ou=p,dc=x', { uid: 'dois', entryUUID: 'u-5' }), p('cn=d2,ou=p,dc=x', { uid: 'dois', entryUUID: 'u-6' }), p('cn=n2,ou=g,dc=x', { cn: 'n2', member: 'cn=G,ou=p,dc=x' })]);
  A = await ambiente({ http: true, env: { LDAP_URL: ld.url, LDAP_BASE: 'dc=x', LDAP_USUARIO: 'cn=leitor,dc=x', LDAP_SENHA: conta, LDAP_BASE_GRUPOS: 'ou=g,dc=x' } }); B = A.no.base;
  const g = A.no.p.objeto('grupo', 'n1'); const c = await cliente(B, 'admin'); await c('PUT', 'admin/grupos', { ...g, diretorio: 'soc nivel 1; outro' });
}); after(async () => { await A?.fim(); await ld?.fechar(); });

test('LDAP: entra com a senha da rede e recebe só os grupos permitidos', async () => {
  const c = await cliente(B, 'RUI', senhaRede), e = (await c('GET', 'inicio')).j.eu; assert.deepEqual([e.nome, e.login, e.admin, e.grupos], ['Rui Reis', 'rui', false, ['n1']]); const u = await A.banco.um("SELECT senha,externo FROM usuarios WHERE login='rui'"); assert.deepEqual(u, { senha: null, externo: 'ldap|u-1' });
  const g = await cliente(B, 'gil', senhaRede); assert.deepEqual((await g('GET', 'inicio')).j.eu.grupos, ['n2'], 'grupo achado pela busca de membros');
  assert.equal((await A.banco.um("SELECT count(*) n FROM usuarios WHERE externo LIKE 'ldap|%'")).n, 2);
});
test('LDAP: senha vazia, errada, filtro injetado, sem grupo e login ambíguo não entram', async () => {
  const c = await cliente(B), t = (login, senha) => c('POST', 'entrar', { login, senha }).then(r => r.s), a = ld.binds.length; assert.equal(await t('rui', ''), 401); assert.equal(await t('rui', undefined), 401); assert.equal(await t('rui', { a: 1 }), 401); assert.ok(ld.binds.slice(a).every(([, n]) => n > 0), 'senha vazia nunca chega ao diretório');
  assert.equal(await t('rui', 'errada'), 401); for (const x of ['*', 'r*', 'rui)(uid=*', 'x)(|(uid=rui', '\\2a']) assert.equal(await t(x, senhaRede), 401, x); assert.equal(await t('dois', senhaRede), 401); assert.equal(await t('sem', senhaRede), 403); assert.equal(escapar('a*(b)\\\0'), 'a\\2a\\28b\\29\\5c\\00');
});
test('LDAP: conta local não é assumida por login igual na rede', async () => {
  const c = await cliente(B); assert.equal((await c('POST', 'entrar', { login: 'ana', senha: senhaRede })).s, 401); assert.equal((await c('POST', 'entrar', { login: 'ana', senha: SENHA })).s, 200);
});
test('LDAP: bloqueia tentativas, exige segundo fator e não troca a senha daqui', async () => {
  const r = await cliente(B, 'rui', senhaRede), s = await r('POST', 'senha', { atual: senhaRede, nova: 'x'.repeat(20) }); assert.equal(s.s, 400); assert.match(s.j.erro, /organização/); const a = await cliente(B, 'admin'), g = await a('PUT', 'admin/usuarios', { id: (await A.banco.um("SELECT id FROM usuarios WHERE login='rui'")).id, nome: 'Rui', grupos: ['n1'], novaSenha: true }); assert.match(g.j.erro, /organização/); const p = (await a('GET', 'admin/acesso')).j.parametros; await a('PUT', 'admin/parametros', { ...p, exigirMfa: true }); assert.equal((await r('GET', 'tarefas')).s, 403); await A.banco.q("UPDATE objetos SET dados=dados||'{\"exigirMfa\":false}' WHERE tipo='parametros'"); await A.no.p.mudou(A.banco);
  const c = await cliente(B); for (let i = 0; i < 5; i++) await c('POST', 'entrar', { login: 'rui', senha: 'errada' }); assert.equal((await c('POST', 'entrar', { login: 'rui', senha: senhaRede })).s, 429); await A.banco.q('UPDATE usuarios SET bloqueado_ate=NULL,falhas=0');
});
test('LDAP: diretório fora do ar não derruba as contas locais', async () => { ld.fora = true; try { const c = await cliente(B); assert.equal((await c('POST', 'entrar', { login: 'rui', senha: senhaRede })).s, 503); assert.equal((await c('POST', 'entrar', { login: 'gabi', senha: SENHA })).s, 200); } finally { ld.fora = false; } });
test('LDAP: recusa configuração que exporia senha', () => { const n = o => () => new Diretorio({ LDAP_BASE: 'dc=x', ...o }); assert.throws(n({ LDAP_URL: 'ldap://dc.invalid' }), /criptografia/); assert.throws(n({ LDAP_URL: 'http://x' })); assert.throws(n({ LDAP_URL: 'ldaps://dc.invalid', LDAP_FILTRO: '(uid=a)' }), /login/); n({ LDAP_URL: 'ldaps://dc.invalid' })(); });
