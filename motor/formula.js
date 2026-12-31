/* Linguagem dos campos calculados: IF([Status]="Fechado", DATEDIF([Criado em],[Fechado em],HOUR), 0).
   Tem analisador próprio: nenhuma fórmula vira código JavaScript. */
const PRECED = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 };

export function analisar(fonte) {
  const re = /\s*(?:(\d+(?:\.\d+)?)|"((?:[^"]|"")*)"|\[([^\]]+)\]|([A-Za-z][A-Za-z0-9_.]*)|(<>|<=|>=|[-+*/^&=<>(),]))/y;
  const fichas = [];
  const fim = fonte.trimEnd().length;
  while (re.lastIndex < fim) {
    const em = re.lastIndex, m = re.exec(fonte);
    if (!m) throw new Error(`Fórmula inválida perto de "${fonte.slice(em, em + 12)}"`);
    fichas.push(m[1] ? { t: 'num', v: +m[1] } : m[2] !== undefined ? { t: 'txt', v: m[2].replaceAll('""', '"') } : m[3] ? { t: 'campo', v: m[3] } : m[4] ? { t: 'nome', v: m[4].toUpperCase() } : { t: m[5] });
  }
  let i = 0;
  const pega = t => { if (fichas[i]?.t !== t) throw new Error(`Faltou "${t}" na fórmula`); i++; };
  function expr(min = 0) {
    let a = um();
    while (fichas[i] && PRECED[fichas[i].t] > min) { const op = fichas[i++].t; a = { t: 'op', op, a, b: expr(PRECED[op]) }; }
    return a;
  }
  function um() {
    const f = fichas[i++];
    if (!f) throw new Error('A fórmula terminou antes da hora');
    if (f.t === '-') return { t: 'op', op: '-', a: { t: 'num', v: 0 }, b: um() };
    if (f.t === '(') { const a = expr(); pega(')'); return a; }
    if (f.t !== 'nome') { if (['num', 'txt', 'campo'].includes(f.t)) return f; throw new Error(`"${f.t}" fora de lugar na fórmula`); }
    if (fichas[i]?.t !== '(') return { t: 'const', v: f.v };
    if (!FUNCOES[f.v]) throw new Error(`Função desconhecida: ${f.v}`);
    i++;
    const args = [];
    if (fichas[i]?.t !== ')') do args.push(expr()); while (fichas[i]?.t === ',' && ++i);
    pega(')');
    return { t: 'fn', v: f.v, args };
  }
  const arv = expr();
  if (i < fichas.length) throw new Error('Há termos sobrando na fórmula');
  return arv;
}

const plano = v => (Array.isArray(v) ? v.flat(9) : [v]).filter(x => x !== null && x !== undefined && x !== '');
const um = v => (Array.isArray(v) ? (v.length > 1 ? v.join(', ') : v[0] ?? null) : v);
const num = v => { v = um(v); if (v === null || v === '') return 0; const n = typeof v === 'number' ? v : typeof v === 'boolean' ? +v : Number(v); if (Number.isNaN(n)) throw new Error(`"${v}" não é número`); return n; };
const nums = a => plano(a).map(num);
const txt = v => String(um(v) ?? '');
const data = v => { v = um(v); if (!v) return null; const d = typeof v === 'number' ? v : Date.parse(v); if (Number.isNaN(d)) throw new Error(`"${v}" não é data`); return d; };
const iso = n => (n === null ? null : new Date(n).toISOString());
const UNID = { MINUTE: 6e4, HOUR: 36e5, DAY: 864e5, WEEK: 6048e5 };
/* Datas do calendário seguem o horário de Brasília, fixo em UTC-3. */
const BR = 3 * 36e5, local = d => new Date(d - BR);
const parte = f => a => { const d = data(a); return d === null ? null : f(local(d)); };
function igual(a, b) {
  if (Array.isArray(a) && a.length > 1) return a.some(x => igual(x, b));
  a = um(a); b = um(b);
  if (a === null || a === undefined || b === null || b === undefined) return (a ?? '') === (b ?? '');
  return typeof a === 'number' || typeof b === 'number' ? Number(a) === Number(b) : String(a).toLowerCase() === String(b).toLowerCase();
}
const ord = v => { v = um(v); return typeof v === 'string' && /^\d{4}-\d\d-\d\d/.test(v) ? Date.parse(v) : num(v); };

/* Recebem os argumentos ainda não avaliados quando `preguica` é verdadeiro. */
const FUNCOES = {
  IF: { preguica: true, f: (a, av) => (av(a[0]) ? av(a[1]) : a[2] ? av(a[2]) : null) },
  AND: { preguica: true, f: (a, av) => a.every(x => av(x)) },
  OR: { preguica: true, f: (a, av) => a.some(x => av(x)) },
  NOT: { f: a => !a },
  ISEMPTY: { f: a => plano(a).length === 0 },
  NOVALUE: { f: () => null },
  REF: { preguica: true, f: (a, av, ctx) => ctx.referencia(nomeDe(a[0]), nomeDe(a[1])) },
  VALUEOF: { preguica: true, f: (a, av) => av(a[a.length - 1]) },
  SELECTEDVALUENUMBER: { preguica: true, f: (a, av, ctx) => ctx.pesos(nomeDe(a[0])) },
  CONTAINS: { preguica: true, f: (a, av) => { const v = plano(av(a[1])), alvos = a.slice(2).flatMap(x => plano(av(x))), tem = x => v.some(y => igual(y, x) || (v.length === 1 && String(y).toLowerCase().includes(String(x).toLowerCase()))); return { ANY: alvos.some(tem), ALL: alvos.every(tem), EXACT: alvos.length === v.length && alvos.every(tem), NONE: !alvos.some(tem) }[a[0].v]; } },
  COUNT: { f: (...a) => plano(a).length },
  COUNTIF: { f: (a, alvo) => plano(a).filter(x => igual(x, alvo)).length },
  SUM: { f: (...a) => nums(a).reduce((s, x) => s + x, 0) },
  AVERAGE: { f: (...a) => { const n = nums(a); return n.length ? n.reduce((s, x) => s + x, 0) / n.length : null; } },
  MAX: { f: (...a) => { const p = plano(a); return p.length ? p.reduce((m, x) => (ord(x) > ord(m) ? x : m)) : null; } },
  MIN: { f: (...a) => { const p = plano(a); return p.length ? p.reduce((m, x) => (ord(x) < ord(m) ? x : m)) : null; } },
  ROUND: { f: (a, c = 0) => { const k = 10 ** num(c); return Math.round((num(a) + Number.EPSILON) * k) / k; } },
  ABS: { f: a => Math.abs(num(a)) },
  NOW: { f: (...a) => iso(a[0]) , agora: true },
  TODAY: { f: n => iso(Math.floor((n - BR) / 864e5) * 864e5 + BR), agora: true },
  DATEADD: { preguica: true, f: (a, av) => { const d = data(av(a[2])); return d === null ? null : iso(d + num(av(a[1])) * unid(a[0])); } },
  DATEDIF: { preguica: true, f: (a, av) => { const x = data(av(a[0])), y = data(av(a[1])); return x === null || y === null ? null : (y - x) / unid(a[2]); } },
  WORKDAY: { f: (a, n) => { let d = data(a), k = num(n); if (d === null) return null; while (k > 0) { d += 864e5; if (![0, 6].includes(local(d).getUTCDay())) k--; } return iso(d); } },
  YEAR: { f: parte(d => d.getUTCFullYear()) }, MONTH: { f: parte(d => d.getUTCMonth() + 1) }, DAY: { f: parte(d => d.getUTCDate()) },
  HOUROF: { f: parte(d => d.getUTCHours()) }, WEEKDAY: { f: parte(d => d.getUTCDay() + 1) },
  CONCATENATE: { f: (...a) => a.map(txt).join('') },
  UPPER: { f: a => txt(a).toUpperCase() }, LOWER: { f: a => txt(a).toLowerCase() }, TRIM: { f: a => txt(a).trim() },
  LEN: { f: a => txt(a).length }, LEFT: { f: (a, n) => txt(a).slice(0, num(n)) }, RIGHT: { f: (a, n) => (num(n) ? txt(a).slice(-num(n)) : '') },
  SUBSTRING: { f: (a, i, n) => txt(a).substr(num(i) - 1, num(n)) },
};
export const NOMES_FUNCOES = Object.keys(FUNCOES);
const nomeDe = n => { if (n?.t !== 'campo') throw new Error('Esperava um campo entre colchetes'); return n.v; };
const unid = n => UNID[n?.v] || (() => { throw new Error('Unidade de tempo inválida: use MINUTE, HOUR, DAY ou WEEK'); })();

/* ctx: campo(nome), referencia(refs, campo), pesos(nome), agora */
export function calcular(arv, ctx) {
  const av = n => {
    switch (n.t) {
      case 'num': case 'txt': return n.v;
      case 'campo': return ctx.campo(n.v);
      case 'const': if (n.v === 'TRUE') return true; if (n.v === 'FALSE') return false; throw new Error(`Nome desconhecido: ${n.v}`);
      case 'fn': {
        const f = FUNCOES[n.v];
        if (f.agora) return f.f(ctx.agora);
        return f.preguica ? f.f(n.args, av, ctx) : f.f(...n.args.map(av));
      }
      default: {
        const a = av(n.a), b = av(n.b);
        switch (n.op) {
          case '=': return igual(a, b);
          case '<>': return !igual(a, b);
          case '&': return txt(a) + txt(b);
          case '+': return num(a) + num(b);
          case '-': return num(a) - num(b);
          case '*': return num(a) * num(b);
          case '/': { const d = num(b); if (!d) throw new Error('Divisão por zero'); return num(a) / d; }
          case '^': return num(a) ** num(b);
        }
        /* Vazio não é maior nem menor que nada. */
        if (!plano(a).length || !plano(b).length) return false;
        const x = ord(a), y = ord(b);
        return { '<': x < y, '>': x > y, '<=': x <= y, '>=': x >= y }[n.op];
      }
    }
  };
  return av(arv);
}
export function camposUsados(arv) {
  const s = [];
  (function anda(n) {
    if (n.t === 'campo') s.push({ nome: n.v });
    if (n.t === 'op') { anda(n.a); anda(n.b); }
    if (n.t === 'fn') { if (n.v === 'REF') s.push({ nome: nomeDe(n.args[0]), remoto: nomeDe(n.args[1]) }); else n.args.forEach(anda); }
  })(arv);
  return s;
}
export const usaAgora = f => /\b(NOW|TODAY)\s*\(/i.test(f || '');
