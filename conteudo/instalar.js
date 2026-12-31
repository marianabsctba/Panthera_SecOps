/* Primeira instalação: aplicações, papéis, painéis, feeds e biblioteca. Tudo ou nada, em uma transação. */
import { APLICACOES } from './aplicacoes.js';
import { GRUPOS, PAPEIS } from './papeis.js';
import { PROCEDIMENTOS, TAREFAS_VIOLACAO, PERGUNTAS } from './biblioteca.js';
import { RELATORIOS, PAINEIS, ESPACOS, FEEDS } from './paineis.js';
import { Trabalho } from '../motor/trabalho.js';

export async function instalar(p, t) {
  const S = p.constructor.SISTEMA, apps = structuredClone(APLICACOES), todas = new Map(apps.map(a => [a.id, a])), erros = [];
  let n = 1000;
  for (const a of apps) { a.num = ++n; for (const c of a.campos) { c.num = ++n; for (const o of c.opcoes || []) o.num = ++n; } erros.push(...p.validarApp(a, todas).map(e => `${a.nome}: ${e}`)); }
  if (erros.length) throw new Error(erros.join('\n'));
  for (const a of apps) await t.q('INSERT INTO apps(id,meta) VALUES($1,$2)', [a.id, a]);
  const objs = [...[['grupo', GRUPOS], ['papel', PAPEIS], ['relatorio', RELATORIOS], ['painel', PAINEIS], ['espaco', ESPACOS], ['feed', FEEDS]].flatMap(([k, l]) => l.map(o => [k, o])), ['parametros', { id: 'seguranca', minimoSenha: 12, tentativas: 5, bloqueioMin: 15, sessaoMin: 30, sessaoMaxHoras: 12, exigirMfa: false }]];
  for (const [k, { id, ...d }] of objs) await t.q('INSERT INTO objetos(tipo,id,dados) VALUES($1,$2,$3)', [k, id, d]);
  await p.mudou(t);
  const w = new Trabalho(p, t, S, Date.now());
  for (const [nome, categoria, fase, tarefas] of PROCEDIMENTOS) { const r = await w.salvar('bib_procedimentos', null, { nome, categoria, fase }); for (const [i, [x, orientacao]] of tarefas.entries()) await w.salvar('bib_tarefas', null, { nome: x, orientacao, ordem: i + 1, procedimento: [r.id] }); }
  for (const [nome, descricao, norma, area, ob, destino] of TAREFAS_VIOLACAO) await w.salvar('bib_violacao', null, { nome, descricao, norma, area, obrigatoria: ob, destino: [destino] });
  for (const [enunciado, tema, respostas] of PERGUNTAS) await w.salvar('bib_perguntas', null, { enunciado, tema, respostas });
  await w.concluir();
}
