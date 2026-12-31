/* Filtros com lógica avançada ("1 E (2 OU 3)"). Usado no servidor e no formulário do navegador. */
export const OPERADORES = {
  igual: 'é igual a', diferente: 'é diferente de', contem: 'contém', naoContem: 'não contém',
  vazio: 'está vazio', naoVazio: 'está preenchido', maior: 'é maior que', menor: 'é menor que',
  entre: 'está entre', ultimosDias: 'nos últimos (dias)', proximosDias: 'nos próximos (dias)', antesDeAgora: 'já passou',
  usuarioAtual: 'inclui o usuário atual', mudou: 'mudou', mudouPara: 'mudou para',
};
const POR_TIPO = {
  texto: ['contem', 'naoContem', 'igual', 'diferente', 'vazio', 'naoVazio'],
  numero: ['igual', 'diferente', 'maior', 'menor', 'entre', 'vazio', 'naoVazio'],
  data: ['ultimosDias', 'proximosDias', 'antesDeAgora', 'maior', 'menor', 'entre', 'vazio', 'naoVazio'],
  lista: ['igual', 'diferente', 'vazio', 'naoVazio'],
  usuarios: ['usuarioAtual', 'igual', 'diferente', 'vazio', 'naoVazio'],
};
export function operadoresDe(tipo) {
  if (['publicado', 'atualizado'].includes(tipo)) return POR_TIPO.data;
  if (tipo === 'codigo') return POR_TIPO.numero;
  if (tipo === 'ip') return POR_TIPO.texto;
  return POR_TIPO[tipo] || ['vazio', 'naoVazio'];
}

export const vazio = v => v === null || v === undefined || v === '' || (Array.isArray(v) ? v.length === 0 : typeof v === 'object' && Object.keys(v).length === 0);
const lista = v => (vazio(v) ? [] : Array.isArray(v) ? v : [v]);
const texto = v => lista(v).join(' ').toLocaleLowerCase('pt-BR');
/* Número e data viram número, para comparar com o mesmo operador. */
export function ordinal(v) {
  if (typeof v === 'number') return v;
  if (vazio(v) || Array.isArray(v)) return NaN;
  return /^\d{4}-\d{2}-\d{2}/.test(v) ? Date.parse(v) : Number(v);
}
const mesmos = (a, b) => JSON.stringify(vazio(a) ? null : a) === JSON.stringify(vazio(b) ? null : b);

export function testar(c, ler, ctx = {}) {
  const v = ler(c.campo), alvo = c.valor, agora = ctx.agora ?? Date.now(), dia = 864e5;
  const cruza = () => { const b = lista(alvo).map(String); return lista(v).some(x => b.includes(String(x))); };
  switch (c.op) {
    case 'igual': return typeof v === 'number' ? v === Number(alvo) : cruza();
    case 'diferente': return typeof v === 'number' ? v !== Number(alvo) : !cruza();
    case 'contem': return texto(v).includes(texto(alvo));
    case 'naoContem': return !texto(v).includes(texto(alvo));
    case 'vazio': return vazio(v);
    case 'naoVazio': return !vazio(v);
    case 'maior': return ordinal(v) > ordinal(alvo);
    case 'menor': return ordinal(v) < ordinal(alvo);
    case 'entre': return ordinal(v) >= ordinal(alvo?.[0]) && ordinal(v) <= ordinal(alvo?.[1]);
    case 'ultimosDias': return ordinal(v) <= agora && ordinal(v) >= agora - Number(alvo) * dia;
    case 'proximosDias': return ordinal(v) >= agora && ordinal(v) <= agora + Number(alvo) * dia;
    case 'antesDeAgora': return ordinal(v) < agora;
    case 'usuarioAtual': return lista(v).some(x => (ctx.identidades || []).includes(x));
    case 'mudou': return !!ctx.anterior && !mesmos(v, ctx.anterior(c.campo));
    case 'mudouPara': return !!ctx.anterior && !mesmos(v, ctx.anterior(c.campo)) && cruza();
    default: throw new Error(`Operador desconhecido: ${c.op}`);
  }
}

/* Lê a lógica e devolve a árvore: número da condição, ou [operador, ...ramos]. Sem lógica, tudo precisa ser verdadeiro. */
export function arvoreLogica(expr, n) {
  if (!expr?.trim()) return ['E', ...Array.from({ length: n }, (_, i) => i)];
  const t = expr.toUpperCase().match(/\d+|\(|\)|[A-ZÃ]+|\S/g);
  let i = 0;
  const falha = m => { throw new Error(`Lógica inválida: ${m}`); };
  const ou = () => { let a = e(); while (['OU', 'OR'].includes(t[i])) { i++; a = ['OU', a, e()]; } return a; };
  const e = () => { let a = um(); while (['E', 'AND'].includes(t[i])) { i++; a = ['E', a, um()]; } return a; };
  const um = () => {
    const x = t[i++];
    if (x === undefined) falha('faltou um termo no fim');
    if (['NÃO', 'NAO', 'NOT'].includes(x)) return ['NÃO', um()];
    if (x === '(') { const a = ou(); if (t[i++] !== ')') falha('faltou fechar parênteses'); return a; }
    if (!/^\d+$/.test(x)) falha(`"${x}" não é um número de condição`);
    if (+x < 1 || +x > n) falha(`a condição ${x} não existe`);
    return x - 1;
  };
  const a = ou();
  if (i < t.length) falha(`"${t[i]}" sobrando`);
  return a;
}
export function avaliar(regra, ler, ctx) {
  const c = regra?.condicoes || [];
  if (!c.length) return true;
  const v = a => (typeof a === 'number' ? testar(c[a], ler, ctx) : a[0] === 'E' ? a.slice(1).every(v) : a[0] === 'OU' ? a.slice(1).some(v) : !v(a[1]));
  return v(arvoreLogica(regra.logica, c.length));
}
