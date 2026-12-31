import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { alerta, ambiente } from './apoio.js';
import { buscaGlobal, executar } from '../motor/relatorios.js';
import { conferirAuditoria } from '../motor/trabalho.js';

let A, p, id; before(async () => { A = await ambiente(); ({ no: { p }, id } = A); }); after(() => A?.fim());
const S = () => p.constructor.SISTEMA, cria = (q, app, v, o) => p.trabalhar(q, w => w.salvar(app, null, v), o), muda = (q, r, v, o) => p.trabalhar(q, w => w.salvar(null, r, v), o), age = (q, r, x) => p.trabalhar(q, w => w.agir(r, x)), ve = async (q, r) => { const w = p.ler(q); return w.vista(await w.pegar(r)); }, lista = (q, d) => executar(p.ler(q), d), recusa = (f, re) => assert.rejects(f, e => { assert.match(e.message, re); assert.ok(e.codigo < 500, `código ${e.codigo}`); return true; });

test('alertas viram um incidente só, e reenvio não duplica', async () => {
  const f = p.objeto('feed', 'wazuh'), r = await A.no.feeds.receber(f, [alerta(1), alerta(2), alerta(1), alerta(3, { nivel: 3 }), alerta(4, { maquina: 'srv-2' })]);
  assert.deepEqual([r.criados, r.atualizados, r.falhas], [4, 1, 0]); const l = await lista(S(), { app: 'incidentes' }); assert.equal(l.total, 2);
  assert.equal((await lista(S(), { app: 'alertas', filtros: [{ campo: 'incidente', op: 'vazio' }] })).total, 1);
});
test('incidente completo: triagem, escalonamento, perícia, remediação e fechamento', async () => {
  const i = (await cria(id.ana, 'incidentes', { titulo: 'Ransomware no servidor', severidade: ['critica'] })).id;
  assert.equal((await ve(id.ana, i)).valores.prioridade[0], 'alta'); await recusa(muda(id.ana, i, { status: ['fechado'] }), /só muda pelo workflow/); await recusa(age(id.ana, i, 'n1__u_fechado'), /não está disponível/);
  await age(id.ana, i, 'fila__u_assume'); await muda(id.ana, i, { categoria: ['ransomware'] }); let v = await ve(id.ana, i); assert.deepEqual(v.valores.responsavel, [`u:${id.ana}`]); assert.ok(v.valores.tarefas_abertas > 0, 'gerou tarefas');
  await recusa(age(id.ana, i, 'n1__u_escala'), /preencha/); await muda(id.ana, i, { motivo_escalonamento: 'Cifrou arquivos' }); await age(id.ana, i, 'n1__u_escala'); await recusa(age(id.ana, i, 'fila2__u_assume2'), /não está disponível/); await age(id.davi, i, 'fila2__u_assume2');
  await age(id.davi, i, 'n2__u_pericia'); await recusa(age(id.davi, i, 'pericia__u_periciado'), /Registre a análise/); await cria(id.davi, 'forense', { titulo: 'Disco', tipo: ['host'], incidente: [i] }); await age(id.davi, i, 'pericia__u_periciado');
  const f = (await cria(id.davi, 'achados', { nome: 'Corrigir', descricao: 'x', incidente: [i], criticidade: ['alta'], tipo: ['aplicar_correcao'] })).id; await age(id.davi, i, 'n2__u_remedia'); assert.equal((await ve(id.davi, i)).fluxo.tipo, 'esperar');
  await age(id.nina, f, 'aberto__u_corrige'); await muda(id.nina, f, { solucao: 'Feito' }); await age(id.nina, f, 'corrige__u_verifica'); await age(id.davi, f, 'verifica__u_fecha'); v = await ve(id.davi, i); assert.equal(v.fluxo.nome, 'Revisão final', 'seguiu sozinho quando o achado fechou');
  await muda(id.davi, i, { resultado: ['verdadeiro_positivo'], resumo: 'ok' }); await recusa(age(id.davi, i, 'revisao__u_fechado'), /Ainda há tarefa/);
  for (const a of ['tarefas', 'procedimentos']) for (const l of (await lista(S(), { app: a, filtros: [{ campo: 'incidente', op: 'igual', valor: [i] }] })).linhas) await muda(id.davi, l.id, { status: ['concluida'] });
  await age(id.davi, i, 'revisao__u_fechado'); v = await ve(id.davi, i); assert.deepEqual([v.valores.status[0], v.valores.sla[0], v.fluxo.estado], ['fechado', 'cumprido', 'concluido']); assert.ok(v.tempos.length > 4);
});
test('trocar a categoria dispensa os procedimentos que não começaram', async () => {
  const i = (await cria(id.ana, 'incidentes', { titulo: 'x', categoria: ['phishing'] })).id, n = async s => (await lista(S(), { app: 'procedimentos', filtros: [{ campo: 'incidente', op: 'igual', valor: [i] }, { campo: 'status', op: 'igual', valor: [s] }] })).total, a = await n('nao_iniciada'); assert.ok(a > 0);
  await muda(id.ana, i, { categoria: ['malware'] }); assert.equal(await n('nao_aplicavel'), a); await muda(id.ana, i, { categoria: ['phishing', 'malware'] }); assert.equal(await n('nao_aplicavel'), 0);
});
test('SLA e cronômetro contam o tempo certo', async () => {
  const t0 = Date.now() - 5 * 36e5, i = (await cria(id.ana, 'incidentes', { titulo: 'Relógio', severidade: ['critica'], prioridade_manual: ['critica'] }, { agora: t0 })).id; await p.trabalhar(id.ana, w => w.agir(i, 'fila__u_assume'), { agora: t0 + 36e5 }); await p.trabalhar(S(), w => w.recalcular(i));
  const v = await ve(id.ana, i); assert.equal(v.valores.sla[0], 'estourado'); assert.ok(Math.abs(v.valores.fila_n1 - 5) < 0.05); assert.equal(Date.parse(v.valores.prazo), t0 + 4 * 36e5);
});
test('permissão do registro: violação só aparece para quem deve', async () => {
  const v = (await cria(id.lia, 'violacoes', { nome: 'Vazamento ZETA', titulares: 10 })).id; assert.equal((await ve(id.iara, v)).titulo, 'Vazamento ZETA'); for (const q of ['ana', 'davi', 'nina']) await recusa(ve(id[q], v), /não encontrado/);
  assert.equal((await buscaGlobal(p.ler(id.ana), 'zeta')).length, 0); assert.equal((await buscaGlobal(p.ler(id.lia), 'zeta')).length, 1); await recusa(lista(id.ana, { app: 'violacoes' }), /não permite ler/);
  assert.equal((await lista(id.oto, { app: 'violacoes' })).total, 0, 'papel lê a aplicação, mas a permissão do registro barra'); assert.equal((await lista(id.oto, { app: 'violacoes', agrupar: [{ campo: 'status' }] })).total, 0);
  const i = (await cria(id.gabi, 'incidentes', { titulo: 'Com violação' })).id; await p.trabalhar(id.gabi, w => w.vincular(i, 'violacoes', v)); const h = JSON.stringify([await ve(id.ana, i), await p.ler(id.ana).historico(i)]); assert.ok(!h.includes('ZETA'));
  await recusa(lista(id.ana, { app: 'incidentes', filtros: [{ campo: 'violacoes.nome', op: 'contem', valor: 'z' }] }), /não tem acesso/);
});
test('campo privado não vaza por leitura, filtro, ordem, exportação ou busca', async () => {
  const a = structuredClone({ ...p.constructor.limpo(p.app('dispositivos')) }), c = a.campos.find(x => x.id === 'sistema'); c.privado = { ler: ['gestao_soc'] }; await p.mudarMeta(t => p.gravarApp(t, a)); const d = (await cria(id.gabi, 'dispositivos', { nome: 'srv-x', sistema: 'SEGREDO-OS' })).id;
  assert.equal((await ve(id.gabi, d)).valores.sistema, 'SEGREDO-OS'); assert.ok(!JSON.stringify(await ve(id.ana, d)).includes('SEGREDO')); for (const e of [{ filtros: [{ campo: 'sistema', op: 'contem', valor: 'seg' }] }, { ordem: [{ campo: 'sistema' }] }, { colunas: ['sistema'] }, { agrupar: [{ campo: 'sistema' }] }]) await recusa(lista(id.ana, { app: 'dispositivos', ...e }), /não tem acesso/);
  assert.equal((await buscaGlobal(p.ler(id.gabi), 'segredo-os')).length, 0); assert.ok(!JSON.stringify(await p.ler(id.ana).historico(d)).includes('SEGREDO'));
});
test('salvar sem enxergar uma ligação não a apaga', async () => {
  const x = (await cria(id.lia, 'violacoes', { nome: 'Oculta' })).id, a = structuredClone(p.constructor.limpo(p.app('diario'))); a.campos.splice(1, 0, { id: 'viol', tipo: 'ref', nome: 'Violação ligada', alvo: 'violacoes', multiplo: true }); await p.mudarMeta(t => p.gravarApp(t, a));
  const d = (await cria(S(), 'diario', { titulo: 'n', texto: 't', viol: [x] })).id; assert.deepEqual((await ve(id.ana, d)).valores.viol, []); await muda(id.ana, d, { viol: null, titulo: 'n2' }); assert.deepEqual((await A.banco.um('SELECT dados FROM registros WHERE id=$1', [d])).dados.viol, [x]);
  await recusa(muda(id.ana, d, { viol: [x + 0, 999999] }), /não encontrado/);
});
test('o servidor recusa entrada inválida sem gravar', async () => {
  const n = async () => (await A.banco.um('SELECT count(*) n FROM registros')).n, a = await n();
  for (const [v, re] of [[{}, /Título/], [{ titulo: 'x', severidade: ['nao_existe'] }, /não está na lista/], [{ titulo: 'x', inexistente: 1 }, /desconhecido/], [{ titulo: 'x', ocorrido: 'ontem' }, /data válida/], [{ titulo: 'x', equipe: [1] }, /não encontrado/], [{ titulo: 'x', links: [{ url: 'javascript:alert(1)' }] }, /http/], [{ titulo: { a: 1 } }, /texto/], [{ titulo: 'a'.repeat(301) }, /300/], [{ titulo: 'x', responsavel: ['u:99999'] }, /não encontrado/]]) await recusa(cria(id.ana, 'incidentes', v), re);
  assert.equal(await n(), a); await recusa(cria(id.oto, 'incidentes', { titulo: 'x' }), /não permite criar/); await recusa(cria(id.ana, 'dispositivos', { nome: 'x' }), /não permite criar/);
});
test('busca: operadores, relação, lógica, estatística e tentativa de injeção', async () => {
  for (let k = 0; k < 6; k++) await cria(id.elis, 'investigacoes', { titulo: `Caso 100%_${k}`, tipo: [k % 2 ? 'outra' : 'malware'].filter(x => p.app('investigacoes').por.get('tipo').opcoes.some(o => o.id === x)) }); const q = async (o, app = 'investigacoes') => (await lista(id.elis, { app, ...o })).total;
  assert.equal(await q({ texto: '100%_' }), 6); assert.equal(await q({ texto: '100__' }), 0, '% e _ são texto'); assert.equal(await q({ filtros: [{ campo: 'titulo', op: 'contem', valor: '_3' }, { campo: 'titulo', op: 'contem', valor: '_4' }], logica: '1 OU 2' }), 2);
  assert.equal(await q({ filtros: [{ campo: 'titulo', op: 'contem', valor: "' OR 1=1 --" }] }), 0); for (const campo of ["titulo' OR '1'='1", 'constructor', '__proto__', 'titulo.x']) await recusa(lista(id.elis, { app: 'investigacoes', filtros: [{ campo, op: 'vazio' }] }), /não tem acesso/);
  await recusa(lista(id.elis, { app: 'investigacoes', logica: '1 E 9', filtros: [{ campo: 'titulo', op: 'naoVazio' }] }), /não existe/); await recusa(lista(id.elis, { app: 'investigacoes', filtros: [{ campo: 'titulo', op: 'sql', valor: 1 }] }), /operador/);
  const i = (await cria(id.elis, 'incidentes', { titulo: 'Rel' })).id; await cria(id.elis, 'achados', { nome: 'A1', descricao: 'd', incidente: [i], criticidade: ['alta'], tipo: ['aplicar_correcao'] }); assert.equal(await q({ filtros: [{ campo: 'incidente.titulo', op: 'igual', valor: 'Rel' }] }, 'achados'), 1); assert.ok(await q({ filtros: [{ campo: 'achados', op: 'vazio' }] }, 'incidentes') > 0);
  const g = await lista(id.elis, { app: 'incidentes', agrupar: [{ campo: 'criado', parte: 'dia' }, { campo: 'prioridade' }] }); assert.equal(g.series.flatMap(s => s.valores).reduce((a, b) => a + b, 0), g.total); assert.equal((await lista(id.elis, { app: 'incidentes', exibicao: 'numero', estatistica: { op: 'contar' } })).valor, g.total);
  for (const r of p.listar('relatorio')) await executar(p.ler(S()), r); for (const r of p.listar('relatorio')) if (p.pode(p.ficha(id.gabi), r.app, 'R')) await executar(p.ler(id.gabi), r);
});
test('lixeira não existe: excluir tira ligações e filhos, e a trilha guarda', async () => {
  const b = (await cria(id.elis, 'bib_procedimentos', { nome: 'P', categoria: ['malware'], fase: ['contencao'] })).id, t = (await cria(id.elis, 'bib_tarefas', { nome: 'T', procedimento: [b] })).id; await recusa(p.trabalhar(id.ana, w => w.excluir(b)), /não permite excluir/); await p.trabalhar(id.elis, w => w.excluir(b)); assert.equal((await A.banco.q('SELECT 1 FROM registros WHERE id=ANY($1)', [[b, t]])).length, 0);
  assert.ok(await A.banco.um("SELECT 1 FROM auditoria WHERE acao='excluir registro'"));
});
test('trilha de auditoria não aceita alteração e acusa adulteração', async () => {
  assert.equal((await conferirAuditoria(A.banco)).integra, true); await assert.rejects(A.banco.q("UPDATE auditoria SET acao='x'")); await assert.rejects(A.banco.q('DELETE FROM auditoria'));
  await A.banco.q('ALTER TABLE auditoria DISABLE TRIGGER USER'); await A.banco.q("UPDATE auditoria SET detalhe='forjado' WHERE id=(SELECT min(id) FROM auditoria)"); assert.equal((await conferirAuditoria(A.banco)).integra, false);
});
test('subformulário, matriz, voto e avisos', async () => {
  const i = (await cria(id.ana, 'incidentes', { titulo: 'Campos', cia: { integridade: ['alto'], lixo: ['x'] }, responsavel: [`u:${id.bia}`] })).id, v = await ve(id.ana, i); assert.deepEqual(v.valores.cia, { integridade: ['alto'] }); assert.ok((await A.banco.q('SELECT assunto FROM avisos WHERE usuario=$1', [id.bia])).some(x => /é seu/.test(x.assunto)));
  const k = (await cria(id.gabi, 'politicas', { nome: 'Minuta' })).id; await p.trabalhar(id.gabi, w => w.votar(k, 'aprovacao', 'aprovo')); assert.deepEqual((await ve(id.gabi, k)).valores.aprovacao, { [`u:${id.gabi}`]: 'aprovo' }); await recusa(p.trabalhar(id.gabi, w => w.votar(k, 'aprovacao', 'talvez')), /inválida/);
});
