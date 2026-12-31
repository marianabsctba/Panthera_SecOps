/* Eventos orientados a dados: "se" uma regra é verdadeira, "então" muda layout, opções, datas ou seleções. */
import { avaliar, vazio } from './condicoes.js';

export function dataRelativa(expr, agora = Date.now()) {
  if (expr === 'agora') return new Date(agora).toISOString();
  const m = /^([+-]\d+)([mhd])$/.exec(expr || '');
  if (!m) throw new Error(`Data relativa inválida: ${expr}`);
  return new Date(agora + m[1] * { m: 6e4, h: 36e5, d: 864e5 }[m[2]]).toISOString();
}

export function aplicarEventos(app, valores, { anterior = null, ctx = {}, extra = () => undefined } = {}) {
  const r = { ocultos: new Set(), leitura: new Set(), obrigatorios: new Set(), opcoes: {}, mudancas: {} };
  const eventos = [...(app.eventos || [])].filter(e => e.ativo !== false).sort((a, b) => a.ordem - b.ordem);
  /* O que alguma regra manda mostrar fica oculto até a regra ser verdadeira. */
  for (const ev of eventos) for (const a of ev.acoes) if (a.tipo === 'layout') (a.mostrar || []).forEach(x => r.ocultos.add(x));
  const atual = { ...valores };
  const ler = k => (k in atual ? atual[k] : extra(k)), antes = k => (anterior && k in anterior ? anterior[k] : extra(k));
  const comum = { ...ctx, anterior: anterior ? antes : k => undefined };
  for (const ev of eventos) {
    if (!avaliar(ev.regra, ler, comum)) continue;
    /* Data e seleção só agem quando a regra passa a valer; depois disso a pessoa pode trocar o valor. */
    const novidade = !anterior || !avaliar(ev.regra, antes, { ...comum, anterior: () => undefined });
    for (const a of ev.acoes) {
      if (a.tipo === 'layout') {
        (a.mostrar || []).forEach(x => r.ocultos.delete(x));
        (a.ocultar || []).forEach(x => r.ocultos.add(x));
        (a.leitura || []).forEach(x => r.leitura.add(x));
        (a.obrigatorio || []).forEach(x => r.obrigatorios.add(x));
      } else if (a.tipo === 'filtrar') {
        const ja = r.opcoes[a.campo];
        r.opcoes[a.campo] = ja ? ja.filter(o => a.opcoes.includes(o)) : [...a.opcoes];
      } else if (novidade && (a.sobrescreve || vazio(atual[a.campo]))) {
        const v = a.tipo === 'data' ? dataRelativa(a.valor, ctx.agora) : a.valor;
        r.mudancas[a.campo] = atual[a.campo] = v;
      }
    }
  }
  return r;
}
/* Campo escondido por si, pela seção ou pela aba. */
export function camposOcultos(app, ocultos) {
  const s = new Set(ocultos);
  for (const aba of app.layout.abas) for (const sec of aba.secoes)
    if (ocultos.has(aba.id) || ocultos.has(sec.id)) sec.campos.forEach(c => s.add(c));
  return s;
}
