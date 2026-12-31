/* Workflow avançado: um grafo de nós por aplicação e um trabalho em andamento por registro. */
import { avaliar } from './comum/condicoes.js';

export const NOS = {
  inicio: 'Início', parada: 'Parada', texto: 'Texto', avaliar: 'Avaliar conteúdo', notificar: 'Enviar notificação',
  atualizar: 'Atualizar conteúdo', acao: 'Ação do usuário', esperar: 'Esperar atualização', evento: 'Disparar evento',
};
export function validarFluxo(fluxo) {
  const erros = [], por = new Map(fluxo.nos.map(n => [n.id, n]));
  const conta = t => fluxo.nos.filter(n => n.tipo === t).length;
  if (por.size !== fluxo.nos.length) erros.push('Há nós com o mesmo identificador.');
  if (conta('inicio') !== 1) erros.push('O workflow precisa de exatamente um nó de Início.');
  if (!conta('parada')) erros.push('O workflow precisa de ao menos um nó de Parada.');
  for (const n of fluxo.nos) if (!NOS[n.tipo]) erros.push(`Tipo de nó desconhecido em "${n.nome}".`);
  for (const t of fluxo.transicoes) if (!por.has(t.de) || !por.has(t.para)) erros.push(`A transição "${t.nome || t.id}" aponta para um nó que não existe.`);
  const visto = new Set(), fila = fluxo.nos.filter(n => n.tipo === 'inicio').map(n => n.id);
  while (fila.length) { const x = fila.pop(); if (visto.has(x)) continue; visto.add(x); fluxo.transicoes.filter(t => t.de === x).forEach(t => fila.push(t.para)); }
  for (const n of fluxo.nos) {
    if (n.tipo === 'texto') continue;
    if (!visto.has(n.id)) erros.push(`O nó "${n.nome}" não é alcançado a partir do Início.`);
    const s = fluxo.transicoes.filter(t => t.de === n.id);
    if (n.tipo !== 'parada' && !s.length) erros.push(`O nó "${n.nome}" não tem saída.`);
    if (n.tipo === 'avaliar' && s.filter(t => !t.regra).length !== 1) erros.push(`O nó "${n.nome}" precisa de exatamente uma saída padrão, sem condição.`);
    if (['inicio', 'atualizar', 'notificar', 'evento'].includes(n.tipo) && s.length > 1) erros.push(`O nó "${n.nome}" só pode ter uma saída.`);
  }
  return erros;
}

/* Anda até parar em uma ação de usuário, em uma espera ou no fim. `acoes` faz os efeitos. */
export function andar(fluxo, trabalho, ler, ctx, acoes) {
  const no = id => fluxo.nos.find(n => n.id === id), saidas = id => fluxo.transicoes.filter(t => t.de === id);
  for (let passos = 0; passos < 60; passos++) {
    const n = no(trabalho.no);
    if (!n) return Object.assign(trabalho, { estado: 'erro', erro: 'O nó atual não existe mais no workflow.' });
    let vai;
    if (n.tipo === 'parada') return Object.assign(trabalho, { estado: 'concluido' });
    if (n.tipo === 'acao') return trabalho;
    if (n.tipo === 'atualizar') acoes.atualizar(n);
    if (n.tipo === 'notificar') acoes.notificar(n);
    if (n.tipo === 'evento') acoes.evento(n);
    if (n.tipo === 'avaliar' || n.tipo === 'esperar') {
      const s = saidas(n.id);
      vai = s.find(t => t.regra && avaliar(t.regra, ler, ctx)) || s.find(t => !t.regra && n.tipo === 'avaliar');
      if (!vai) return trabalho;
    } else vai = saidas(n.id)[0];
    if (!vai) return Object.assign(trabalho, { estado: 'erro', erro: `O nó "${n.nome}" não tem saída.` });
    trabalho.no = vai.para;
  }
  return Object.assign(trabalho, { estado: 'erro', erro: 'O workflow entrou em repetição sem fim.' });
}
