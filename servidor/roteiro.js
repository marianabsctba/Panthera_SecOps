/* Feed em JavaScript: cria a thread isolada, atende os pedidos HTTP dela e confere o que volta. */
import { Worker } from 'node:worker_threads';
import { Erro } from '../motor/base.js';
import { lerCsv } from '../motor/feeds.js';

export const TETO = { codigo: 100000, memoria: 128 * 1048576, cpuMs: 20000, totalMs: 240000, pedidoMs: 30000, pedidos: 200, resposta: 20e6, baixado: 60e6, saida: 30e6, estado: 65536, logs: 20 };
/* Cada linha é um endereço que o código pode chamar. Sem http ou https na frente, vale https. */
export function lerHosts(v) {
  const l = [...new Set((Array.isArray(v) ? v : String(v || '').split(/[\s,;]+/)).map(x => String(x).trim()).filter(Boolean))]; if (l.length > 20) throw new Erro('Informe até 20 endereços');
  return l.map(x => { let u; try { u = new URL(/^[a-z]+:\/\//i.test(x) ? x : `https://${x}`); } catch { u = null; } if (!u || !['http:', 'https:'].includes(u.protocol) || u.username || u.password || (u.pathname !== '/' && u.pathname) || u.search || u.hash || u.hostname.includes('*')) throw new Erro(`Endereço permitido inválido: ${x}. Use só o servidor, como https://api.exemplo.org`); return u.origin; });
}
/* O código nunca recebe a senha: escreve {{segredo}} e ela entra aqui, já com o endereço conferido. */
const comSegredo = (t, s) => String(t).replace(/\{\{(segredo|basic:([^{}]*))\}\}/g, (m, k, usuario) => { if (!s) throw new Erro('O código usa a senha, mas este feed não tem senha guardada'); return k === 'segredo' ? s : Buffer.from(`${usuario}:${s}`).toString('base64'); });
async function pedir(p, { hosts, segredo, conta, sinal, buscar, max }) {
  if (++conta.pedidos > max) throw new Erro(`o código passou de ${max} pedidos`); let u; try { u = new URL(p.url); } catch { throw new Erro(`endereço inválido: ${String(p.url).slice(0, 100)}`); }
  if (!hosts.includes(u.origin) || u.username || u.password) throw new Erro(`${u.origin} não está nos endereços permitidos deste feed`); const metodo = String(p.metodo || 'GET').toUpperCase(); if (!['GET', 'POST', 'PUT', 'PATCH'].includes(metodo)) throw new Erro(`método não aceito: ${metodo.slice(0, 20)}`); if (p.corpo !== undefined && metodo === 'GET') throw new Erro('GET não leva corpo');
  if (/\{\{/.test(decodeURIComponent(u.href.replace(/%(?![\da-f]{2})/gi, '%25')))) throw new Erro('Não ponha a senha no endereço: ela ficaria nos registros do servidor. Use um cabeçalho ou o corpo.');
  const cab = new Headers(p.json ? { 'Content-Type': 'application/json' } : {}); try { for (const [k, v] of Object.entries(p.cabecalhos || {})) cab.set(k, comSegredo(v, segredo)); } catch (e) { throw e instanceof Erro ? e : new Erro('há um cabeçalho HTTP inválido'); }
  const corpo = p.corpo === undefined ? undefined : p.json ? comSegredo(p.corpo, segredo && JSON.stringify(segredo).slice(1, -1)) : comSegredo(p.corpo, segredo); let r;
  try {
    r = await buscar(u, { method: metodo, headers: cab, body: corpo, redirect: 'manual', signal: AbortSignal.any([sinal, AbortSignal.timeout(TETO.pedidoMs)]) }); if (r.status >= 300 && r.status < 400 && r.status !== 304) { await r.body?.cancel(); throw new Erro(`${u.origin} mandou para outro endereço (${r.status}). Use o endereço final.`); }
    const ps = []; let n = 0; for await (const b of r.body || []) { n += b.length; if (n > TETO.resposta || (conta.baixado += b.length) > TETO.baixado) throw new Erro('a resposta é grande demais'); ps.push(b); }
    return { status: r.status, ok: r.ok, cabecalhos: Object.fromEntries(r.headers), texto: Buffer.concat(ps).toString('utf8') };
  } catch (e) { throw e instanceof Erro ? e : new Erro(`${u.origin} ${e.name === 'TimeoutError' ? 'não respondeu a tempo' : `não respondeu${e.cause?.code ? ` (${e.cause.code})` : ''}`}`); }
}
export async function rodarCodigo({ codigo, hosts, parametros = {}, segredo, estado = {} }, { buscar = fetch, teto = {} } = {}) {
  const t = { ...TETO, ...teto }, fim = new AbortController(), conta = { pedidos: 0, baixado: 0 }, logs = [];
  const w = new Worker(new URL('./areia.js', import.meta.url), { workerData: { codigo, estado, parametros, csv: lerCsv.toString().replace(/^export\s+/, ''), memoria: t.memoria, cpuMs: t.cpuMs }, env: {}, execArgv: [], stdout: true, stderr: true, resourceLimits: { maxOldGenerationSizeMb: 256 } }); let relogio;
  try {
    const saida = await new Promise((ok, no) => {
      const ruim = m => no(new Erro(`O código parou: ${m}`)); relogio = setTimeout(() => ruim(`passou de ${t.totalMs / 1000} segundos`), t.totalMs);
      w.on('message', m => { if (m.log !== undefined) { if (logs.length < t.logs) logs.push(m.log); } else if (m.saida !== undefined) ok(m.saida); else if (m.erro) ruim(m.erro); else if (m.id) { let p; try { p = JSON.parse(m.pedido); } catch { return ruim('pedido inválido'); } pedir(p, { hosts, segredo, conta, sinal: fim.signal, buscar, max: t.pedidos }).then(r => w.postMessage({ id: m.id, resposta: JSON.stringify(r) }), e => w.postMessage({ id: m.id, erro: e.message })); } });
      w.on('error', e => ruim(e.code === 'ERR_WORKER_OUT_OF_MEMORY' || /memory/i.test(e.message) ? 'usou memória demais' : 'falha interna')); w.on('exit', () => ruim('terminou sem devolver os itens. Falta um await ou um return?'));
    });
    if (saida.length > t.saida) throw new Erro('O código devolveu dados demais'); const o = JSON.parse(saida);
    if (!Array.isArray(o.itens)) throw new Erro('O código precisa devolver uma lista com return'); if (o.itens.some(x => !x || typeof x !== 'object' || Array.isArray(x))) throw new Erro('Cada item da lista precisa ser um objeto, como { id: 1, titulo: "..." }');
    if (!o.estado || typeof o.estado !== 'object' || JSON.stringify(o.estado).length > t.estado) throw new Erro('O estado guardado passou de 64 KB'); return { ...o, logs };
  } catch (e) { if (e instanceof Erro) e.logs = logs; throw e; } finally { clearTimeout(relogio); fim.abort(); await w.terminate(); }
}
