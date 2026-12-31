import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { alerta, ambiente, cliente, esperar } from './apoio.js';

let A, p1, p2, id; before(async () => { A = await ambiente({ nos: 2, http: true }); [p1, p2] = A.nos.map(n => n.p); ({ id } = A); }); after(() => A?.fim());
const n = async (s, v) => (await A.banco.um(s, v)).n;

test('dois nós criam ao mesmo tempo: nenhum código se repete', async () => {
  await Promise.all(Array.from({ length: 80 }, (_, i) => (i % 2 ? p1 : p2).trabalhar(id.ana, w => w.salvar('incidentes', null, { titulo: `C${i}` })))); const s = (await A.banco.q("SELECT seq FROM registros WHERE app='incidentes'")).map(x => x.seq); assert.equal(s.length, 80); assert.equal(new Set(s).size, 80);
});
test('o mesmo lote nos dois nós não duplica alerta nem incidente', async () => {
  const l = Array.from({ length: 25 }, (_, i) => alerta(`c${i}`)), a = await n("SELECT count(*) n FROM registros WHERE app='incidentes'"), r = await Promise.all([...A.nos, ...A.nos].map(x => x.feeds.receber(x.p.objeto('feed', 'wazuh'), l))); assert.equal(r.reduce((x, y) => x + y.falhas, 0), 0, JSON.stringify(r.flatMap(x => x.erros).slice(0, 3))); assert.equal(await n("SELECT count(*) n FROM registros WHERE app='alertas'"), 25); assert.equal(await n("SELECT count(*) n FROM registros WHERE app='incidentes'"), a + 1);
});
test('o mesmo botão apertado por dez pessoas vale uma vez', async () => {
  const i = (await p1.trabalhar(id.ana, w => w.salvar('incidentes', null, { titulo: 'Disputa' }))).id, r = await Promise.allSettled(Array.from({ length: 10 }, (_, k) => (k % 2 ? p1 : p2).trabalhar(k % 2 ? id.ana : id.bia, w => w.agir(i, 'fila__u_assume')))); assert.equal(r.filter(x => x.status === 'fulfilled').length, 1); assert.ok(r.filter(x => x.status === 'rejected').every(x => x.reason.codigo === 403));
});
test('somas entre registros continuam certas sob disputa', async () => {
  const i = (await p1.trabalhar(id.ana, w => w.salvar('incidentes', null, { titulo: 'Soma' }))).id; await Promise.all(Array.from({ length: 30 }, (_, k) => (k % 2 ? p1 : p2).trabalhar(id.ana, w => w.salvar('achados', null, { nome: `A${k}`, descricao: 'd', incidente: [i], criticidade: ['alta'], tipo: ['aplicar_correcao'] })))); assert.equal(Number((await A.banco.um('SELECT dados FROM registros WHERE id=$1', [i])).dados.achados_abertos), 30);
});
test('mudança de permissão em um nó vale na hora no outro', async () => {
  const [a, b] = await Promise.all([cliente(A.nos[0].base, 'admin'), cliente(A.nos[1].base, 'nina')]); assert.equal((await b('POST', 'consulta', { definicao: { app: 'alertas' } })).s, 403); const h = (await a('GET', 'admin/acesso')).j.papeis.find(x => x.id === 'helpdesk'); await a('PUT', 'admin/papeis', { ...h, acessos: { ...h.acessos, alertas: 'R' } }); assert.equal((await b('POST', 'consulta', { definicao: { app: 'alertas' } })).s, 200); await a('PUT', 'admin/papeis', h); assert.equal((await b('POST', 'consulta', { definicao: { app: 'alertas' } })).s, 403);
  const s = await cliente(A.nos[0].base, 'gabi'); assert.equal((await s('GET', 'inicio')).s, 200);
});
test('fila: dois nós dividem o trabalho, erro tenta de novo e nó morto devolve a tarefa', async () => {
  for (let i = 0; i < 60; i++) await p1.enfileirar(A.banco, 'recalcular', { ids: [1] }); await A.banco.q("INSERT INTO fila(tipo,dados,estado,trava_ate,tentativas) VALUES('recalcular','{\"ids\":[1]}','rodando',now()-interval '1 minute',1)"); await p1.enfileirar(A.banco, 'inexistente', {});
  A.nos.forEach(x => x.trabalhador.iniciar()); await esperar(async () => (await n("SELECT count(*) n FROM fila WHERE tipo='recalcular'")) === 0); assert.ok(A.nos.every(x => x.trabalhador.contas.feitas > 0), 'os dois trabalharam'); const e = await esperar(async () => A.banco.um("SELECT * FROM fila WHERE tipo='inexistente' AND estado='pendente' AND tentativas>0")); assert.match(e.erro, /desconhecida/); assert.ok(Date.parse(e.rodar_em) > Date.now());
  await A.banco.q("UPDATE fila SET tentativas=7, rodar_em=now() WHERE id=$1", [e.id]); await esperar(async () => A.banco.um("SELECT 1 FROM fila WHERE id=$1 AND estado='morta'", [e.id]));
});
test('conexão derrubada no meio não deixa nada pela metade e o nó se recupera', async () => {
  const a = await n('SELECT count(*) n FROM registros'); await assert.rejects(p1.trabalhar(id.ana, async w => { await w.salvar('incidentes', null, { titulo: 'Queda' }); await w.t.q('SELECT pg_terminate_backend(pg_backend_pid())'); })); assert.equal(await n('SELECT count(*) n FROM registros'), a); const r = await fetch(`${A.nos[0].base}/saude/pronto`); assert.equal(r.status, 200);
});
