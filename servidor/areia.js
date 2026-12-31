/* Roda o código de um feed em JavaScript dentro de um segundo motor (QuickJS em WebAssembly), em uma thread à parte.
   Ali não existe Node: sem arquivo, processo, variável de ambiente nem rede. A única porta é http(), atendida por quem criou a thread. */
import { parentPort, workerData } from 'node:worker_threads';
import { newQuickJSWASMModuleFromVariant } from 'quickjs-emscripten-core';
import variante from '@jitl/quickjs-wasmfile-release-sync';

const { codigo, estado, parametros, csv, memoria, cpuMs } = workerData;
const q = await newQuickJSWASMModuleFromVariant(variante), rt = q.newRuntime(); rt.setMemoryLimit(memoria); rt.setMaxStackSize(512 * 1024);
let gasto = 0, inicio = 0, estourou = false; rt.setInterruptHandler(() => (estourou ||= gasto + performance.now() - inicio > cpuMs));
const vm = rt.newContext(), espera = new Map(); let n = 0;
/* Só conta o tempo em que o código usa o processador, não o que ele passa esperando resposta. */
const medir = f => { inicio = performance.now(); try { return f(); } finally { gasto += performance.now() - inicio; } };
let acabou = false; const fim = m => { if (acabou) return; acabou = true; parentPort.postMessage(m); parentPort.close(); };
const falha = h => { let e; try { e = vm.dump(h); } catch { /* sem memória até para ler o erro */ } if (estourou) return fim({ erro: `o código passou de ${cpuMs / 1000} segundos de processamento` });
  const linha = /panthera\.js:(\d+)/.exec(e?.stack || '')?.[1], m = e && typeof e === 'object' ? `${e.name && e.name !== 'Error' ? `${e.name}: ` : ''}${e.message ?? 'erro'}` : String(e); fim({ erro: `${m}${linha > 1 ? ` (linha ${linha - 1})` : ''}`.slice(0, 500) }); };
const andar = () => { const r = medir(() => rt.executePendingJobs()); if (estourou) return falha(r.error || vm.undefined); if (r.error) falha(r.error); else if (!acabou && !espera.size) fim({ erro: 'terminou sem devolver os itens. Falta um return?' }); };

const pede = vm.newFunction('pede', h => { const p = vm.newPromise(), id = ++n; espera.set(id, p); parentPort.postMessage({ pedido: vm.getString(h), id }); return p.handle; });
const anota = vm.newFunction('anota', h => { parentPort.postMessage({ log: vm.getString(h).slice(0, 500) }); });
const acaba = vm.newFunction('acaba', h => { fim({ saida: vm.getString(h) }); });
const quebra = vm.newFunction('quebra', h => { falha(h); });
parentPort.on('message', ({ id, resposta, erro }) => {
  const p = espera.get(id); if (!p) return; espera.delete(id);
  if (erro) { const e = vm.newError(erro); p.reject(e); e.dispose(); } else { const s = vm.newString(resposta); p.resolve(s); s.dispose(); }
  p.settled.then(andar); andar();
});

const preparo = `(pede, anota, acaba, quebra, dados) => {
  'use strict'; const { parse, stringify } = JSON, csv = ${csv};
  const http = async (url, o = {}) => { const r = parse(await pede(stringify({ url: String(url), metodo: o.metodo, cabecalhos: o.cabecalhos, corpo: o.corpo === undefined || typeof o.corpo === 'string' ? o.corpo : stringify(o.corpo), json: o.corpo !== undefined && typeof o.corpo !== 'string' }))); return { ...r, json: () => { try { return parse(r.texto); } catch { throw new Error('A resposta de ' + url + ' não é JSON'); } } }; };
  const log = (...l) => anota(l.map(x => (typeof x === 'string' ? x : stringify(x) ?? String(x))).join(' ')), { estado, parametros } = parse(dados);
  return f => { f(http, log, csv, estado, parametros).then(r => { const o = r && !Array.isArray(r) && Array.isArray(r.itens) ? r : { itens: r }; acaba(stringify({ itens: o.itens ?? null, mais: o.mais === true, estado })); }).catch(quebra); };
}`;
const roda = medir(() => vm.evalCode(preparo, 'preparo.js')); if (roda.error) falha(roda.error); else {
  const dados = vm.newString(JSON.stringify({ estado, parametros })), liga = vm.unwrapResult(vm.callFunction(roda.value, vm.undefined, pede, anota, acaba, quebra, dados));
  const f = medir(() => vm.evalCode(`(async (http, log, csv, estado, parametros) => { 'use strict';\n${codigo}\n})`, 'panthera.js'));
  if (f.error) falha(f.error); else { const r = medir(() => vm.callFunction(liga, vm.undefined, f.value)); if (r.error) falha(r.error); else andar(); }
}
