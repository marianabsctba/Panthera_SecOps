import { vazio } from './comum/condicoes.js';
export class Erro extends Error { constructor(m, codigo = 400, campos) { super(m); this.codigo = codigo; this.campos = campos; } }
export const arr = v => (vazio(v) ? [] : Array.isArray(v) ? v : [v]);
export const igual = (a, b) => JSON.stringify(vazio(a) ? null : a) === JSON.stringify(vazio(b) ? null : b);
