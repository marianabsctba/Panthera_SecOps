import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { ambiente, cliente, esperar } from './apoio.js';
import { servidorSftp } from './apoio-feeds.js';
import { curinga, decodificar, lerMarca, lerMensagem, LIMITES, mesmoDestino, validar } from '../servidor/conectores.js';

const senha = randomBytes(9).toString('hex'); let A, B, c, sf, u; before(async () => {
  sf = await servidorSftp({ usuario: 'leitor', senha }); A = await ambiente({ http: true, nos: 2, trabalhar: true }); B = A.no.base; c = await cliente(B, 'admin'); u = new URL(A.url);
  await A.banco.q('CREATE TABLE origem(id bigint PRIMARY KEY, titulo text, sev int, mudou timestamptz)');
}); after(async () => { await A?.fim(); await sf?.fechar(); });
const SEV = { de: 'sev', para: 'severidade', padrao: 'baixa' }, base = { alvo: 'alertas', ativo: true, politica: 'ambos', chave: ['id_externo'] }, mapa = (id, t) => [{ de: id, para: 'id_externo' }, { de: t, para: 'titulo' }, SEV], conta = async p => (await A.banco.um("SELECT count(*)::int n FROM registros WHERE app='alertas' AND dados->>'id_externo' LIKE $1", [p])).n, roda = id => A.no.feeds.rodar(id);
const cria = async f => { const r = await c('PUT', 'admin/feeds', { ...base, id: f.nome, ...f }); assert.equal(r.s, 200, r.j?.erro); await A.no.p.atualizar(); return f.nome; };
const ftp = (o = {}) => ({ protocolo: 'sftp', servidor: '127.0.0.1', porta: sf.porta, usuario: 'leitor', pasta: 'entrada', padrao: '*.csv', impressao: sf.impressao, ...o }), feedFtp = (nome, o) => cria({ nome, tipo: 'ftp', formato: 'csv', mapa: mapa('id', 'nome'), segredoNovo: senha, conexao: ftp(o) });

test('SFTP: não manda a senha antes de reconhecer o servidor', async () => {
  const id = await feedFtp('identidade', { impressao: '' }); await assert.rejects(roda(id), e => e.message.includes(sf.impressao)); await feedFtp(id, { impressao: `SHA256:${'A'.repeat(43)}` }); await assert.rejects(roda(id), /mudou de identidade/); assert.deepEqual(sf.senhas, []);
});
test('SFTP: lê só o que é novo, relê o que mudou e respeita o nome do arquivo', async () => {
  sf.por('entrada/a.csv', 'id;nome\nf1;Um\nf2;Dois\n'); sf.por('entrada/b.CSV', Buffer.from('id;nome\nf3;Ação\n', 'latin1')); sf.por('entrada/c.txt', 'x'); sf.por('outra/d.csv', 'id;nome\nf9;Não\n'); const id = await feedFtp('arquivos'), t = (await c('POST', `admin/feeds/${id}/provar`)).j; assert.deepEqual(t.campos, ['id', 'nome', '_arquivo']); assert.equal(await conta('f%'), 0, 'testar não grava');
  let r = await roda(id); assert.deepEqual([r.lidos, r.criados, r.falhas], [3, 3, 0]); assert.ok(await A.banco.um("SELECT 1 FROM registros WHERE titulo='Ação'"), 'Windows-1252'); r = await roda(id); assert.equal(r.lidos, 0); sf.por('entrada/a.csv', 'id;nome\nf1;Um\nf2;Dois B\nf4;Quatro\n'); r = await roda(id); assert.deepEqual([r.criados, r.atualizados], [1, 2]); assert.equal(await conta('f%'), 4);
});
test('SFTP: mover e apagar só depois de gravar; o que falha fica e é tentado de novo', async () => {
  for (const k of [...sf.arquivos.keys()]) sf.arquivos.delete(k); const id = await feedFtp('mover', { depois: 'mover', destino: 'lidos' }); sf.por('entrada/a.csv', 'id;nome\nm1;Um\n'); sf.por('lidos/a.csv', 'antigo'); sf.por('entrada/ruim.csv', 'id;nome\nm2;Dois\n;Sem chave\n'); let r = await roda(id); assert.deepEqual([r.criados, r.falhas, r.estado], [2, 1, 'parcial']);
  assert.ok(sf.arquivos.has('entrada/ruim.csv')); assert.ok(!sf.arquivos.has('entrada/a.csv')); assert.equal([...sf.arquivos.keys()].filter(k => /^lidos\/\d+-a\.csv$/.test(k)).length, 1, 'não sobrescreve'); assert.equal(sf.arquivos.get('lidos/a.csv').b.toString(), 'antigo');
  for (let i = 1; i < LIMITES.tentativas; i++) r = await roda(id); assert.match(r.erros.at(-1), /não será lido de novo/); assert.equal((await roda(id)).falhas, 0); assert.equal(await conta('m%'), 2, 'repetir não duplica'); const ap = await feedFtp('apagar', { depois: 'apagar', padrao: 'x?.csv' }); sf.por('entrada/x1.csv', 'id;nome\nap1;A\n'); await roda(ap); assert.ok(!sf.arquivos.has('entrada/x1.csv')); assert.equal(await conta('ap%'), 1);
});
test('SFTP: arquivo que cresce durante a leitura fica para depois', async () => {
  const id = await feedFtp('crescendo', { padrao: 'g.csv' }); sf.por('entrada/g.csv', 'id;nome\ng1;Um\n'); sf.aoAbrir = () => { sf.aoAbrir = null; sf.por('entrada/g.csv', 'id;nome\ng1;Um\ng2;Dois\n'); }; const r = await roda(id); assert.equal(r.lidos, 0); assert.match(r.erros[0], /sendo enviado/); assert.equal((await roda(id)).criados, 2);
});
test('senha: cifrada, nunca devolvida, e não segue para outro servidor', async () => {
  const id = await feedFtp('segredo'), g = A.no.p.objeto('feed', id); assert.ok(!JSON.stringify(g).includes(senha)); const l = (await c('GET', 'admin/feeds')).j, f = l.find(x => x.id === id); assert.equal(f.segredo, undefined); assert.equal(f.temSegredo, true); assert.ok(!JSON.stringify((await c('GET', 'admin/pacote')).j).includes(g.segredo));
  assert.equal((await c('PUT', 'admin/feeds', { ...f, nome: 'segredo' })).s, 200, 'sem mudar o servidor, a senha continua'); for (const x of [{ servidor: '127.0.0.2' }, { porta: 2222 }, { usuario: 'outro' }, { protocolo: 'ftp' }, { impressao: `SHA256:${'B'.repeat(43)}` }]) assert.match((await c('PUT', 'admin/feeds', { ...f, conexao: { ...f.conexao, ...x } })).j.erro, /Digite a senha/, JSON.stringify(x));
  const pac = (await c('GET', 'admin/pacote')).j; pac.feed.find(x => x.id === id).conexao.servidor = 'mau.invalid'; assert.equal((await c('POST', 'admin/pacote', pac)).s, 200); await A.no.p.atualizar(); assert.equal(A.no.p.objeto('feed', id).segredo, undefined, 'pacote também não leva a senha'); const g2 = await cliente(B, 'gabi'); assert.equal((await g2('POST', `admin/feeds/${id}/provar`)).s, 403); assert.equal((await g2('GET', 'admin/feeds')).j.find(x => x.id === id).conexao, undefined);
});
const banco = (o = {}) => ({ motor: 'postgres', servidor: '127.0.0.1', porta: u.port, usuario: u.username, banco: u.pathname.slice(1), tls: false, consulta: 'SELECT id, titulo, mudou FROM origem WHERE mudou >= :ultimo ORDER BY mudou', marca: 'mudou', inicio: '2026-01-01', ...o }), feedBd = (nome, o) => cria({ nome, tipo: 'banco', mapa: [{ modelo: 'b{id}', para: 'id_externo' }, { de: 'titulo', para: 'titulo' }, SEV], segredoNovo: decodeURIComponent(u.password), conexao: banco(o) });
test('banco: lê aos poucos pela coluna de controle, sem perder nem duplicar', async () => {
  await A.banco.q("INSERT INTO origem SELECT i,'T'||i,1,'2026-02-01'::timestamptz+i*interval '1 minute' FROM generate_series(1,30) i"); const id = await feedBd('bd'); let r = await roda(id); assert.equal(r.criados, 30); r = await roda(id); assert.deepEqual([r.lidos, r.criados], [1, 0]);
  await A.banco.q("INSERT INTO origem VALUES(31,'Novo',1,'2026-02-01 00:30Z'),(32,'Velho',1,'2026-01-01 12:00Z')"); await A.banco.q("UPDATE origem SET titulo='Mudou',mudou='2026-03-01' WHERE id=5"); r = await roda(id); assert.equal(r.atualizados + r.criados, r.lidos); assert.equal(await conta('b5'), 1); assert.ok(await A.banco.um("SELECT 1 FROM registros WHERE titulo='Mudou'"));
  const antes = LIMITES.linhas; LIMITES.linhas = 10; try { const p = await feedBd('fatias', { consulta: 'SELECT id, titulo FROM origem WHERE id > :ultimo ORDER BY id', marca: 'ID', inicio: '0' }), n = []; for (let i = 0; i < 4; i++) n.push((await roda(p)).lidos); assert.deepEqual(n.slice(0, 3), [10, 10, 10]); await assert.rejects(roda(await feedBd('cheia', { consulta: 'SELECT id,titulo FROM origem', marca: '', inicio: '' })), /Use :ultimo/); await assert.rejects(roda(await feedBd('fora', { consulta: 'SELECT id,titulo FROM origem WHERE id>:ultimo ORDER BY id DESC', marca: 'id', inicio: '0' })), /ordem crescente/); } finally { LIMITES.linhas = antes; }
});
test('banco: não escreve na origem', async () => {
  await A.banco.q("CREATE FUNCTION apaga() RETURNS int LANGUAGE sql AS 'DELETE FROM origem RETURNING 1'"); const n = async () => (await A.banco.um('SELECT count(*)::int n FROM origem')).n, a = await n(); const id = await feedBd('escreve', { consulta: 'SELECT apaga() id', marca: '', inicio: '' }); await assert.rejects(roda(id), /read-only/); assert.equal(await n(), a);
  for (const consulta of ['DELETE FROM origem', 'SELECT 1; DELETE FROM origem', 'UPDATE origem SET sev=1', '']) assert.equal((await c('PUT', 'admin/feeds', { ...base, id: 'bd', nome: 'bd', tipo: 'banco', mapa: mapa('id', 'titulo'), conexao: banco({ consulta }) })).s, 400, consulta); await assert.rejects(roda(await feedBd('tls', { tls: true })), /SSL/i, 'sem TLS no servidor, não rebaixa sozinho');
});
test('um nó por vez, fila e agenda', async () => {
  const id = await feedBd('vez', { consulta: 'SELECT id,titulo,pg_sleep(0.02) FROM origem', marca: '', inicio: '' }), r = await Promise.allSettled([A.nos[0].feeds.rodar(id), (await A.nos[1].p.atualizar(), A.nos[1].feeds.rodar(id))]); assert.deepEqual(r.map(x => x.status).sort(), ['fulfilled', 'rejected']); assert.match(r.find(x => x.reason).reason.message, /já está rodando/);
  assert.deepEqual((await c('POST', `admin/feeds/${id}/rodar`)).j, { naFila: true }); await esperar(async () => (await A.banco.um('SELECT count(*)::int n FROM execucoes WHERE feed=$1', [id])).n >= 2); assert.equal((await A.banco.um('SELECT ocupado FROM feed_estado WHERE feed=$1', [id])).ocupado, null);
});
test('e-mail: leitura da mensagem, de texto, HTML e anexo', async () => {
  const m = ['From: "Fulana" <Fulana@Exemplo.org>', 'To: soc@exemplo.org', 'Subject: =?utf-8?B?SW52YXPDo28=?=', 'Message-ID: <1@x>', 'Date: Thu, 01 Jan 2026 10:00:00 -0300', 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary=b', '', '--b', 'Content-Type: text/html; charset=utf-8', '', '<p>Olá<script>x()</script></p>', '--b', 'Content-Type: text/csv; name=a.csv', 'Content-Disposition: attachment; filename=a.csv', '', 'id;nome', '--b--', ''].join('\r\n'), { item, anexos } = await lerMensagem(Buffer.from(m));
  assert.deepEqual([item.de, item.de_nome, item.assunto, item.id, item.data, item.texto, item.anexos, anexos.length], ['fulana@exemplo.org', 'Fulana', 'Invasão', '<1@x>', '2026-01-01T13:00:00.000Z', 'Olá', 'a.csv', 1]); assert.match((await lerMensagem(Buffer.from('oi'))).item.id, /^sha256:/);
});
test('configuração inválida é recusada', () => {
  const v = (tipo, conexao) => () => validar({ tipo, conexao }), e = { servidor: 'imap.x', usuario: 'a' }; for (const f of [v('ftp', { ...e, protocolo: 'http' }), v('ftp', { ...e, protocolo: 'ftp', pasta: 'a\r\nDELE b' }), v('ftp', { ...e, protocolo: 'ftp', depois: 'mover' }), v('ftp', { ...e, protocolo: 'sftp', impressao: 'md5:1' }), v('ftp', { ...e, servidor: 'http://x', protocolo: 'ftp' }), v('email', { ...e, porta: 70000 }), v('email', { ...e, entrada: 'oauth', cliente: 'x', urlToken: 'http://x.invalid/t' }), v('banco', { ...e, motor: 'postgres', banco: 'b', consulta: 'SELECT :ultimo' }), v('banco', { ...e, servidor: '192.0.2.1', motor: 'mysql', banco: 'b', consulta: 'SELECT 1' })]) assert.throws(f);
  assert.ok(curinga('a*.csv').test('a(1).CSV')); assert.ok(!curinga('a.csv').test('aXcsv')); assert.equal(decodificar(Buffer.from('é', 'latin1')), 'é'); assert.throws(() => lerMarca('abc')); assert.equal(lerMarca('99999999999999999999').v, '99999999999999999999'); assert.ok(!mesmoDestino({ servidor: 'a' }, { servidor: 'b' }));
});
