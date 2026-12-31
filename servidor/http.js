/* HTTP: arquivos, sessão, limites, saúde e métricas. Não guarda estado de ninguém: qualquer nó serve. */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Erro } from '../motor/base.js';
import { achar, anexar, baixar } from './rotas.js';
import { atender, falha } from './compat.js';
import { resumo } from './acesso.js';
import { log } from './log.js';
import { Scim } from './scim.js';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.woff2': 'font/woff2' };
const SEGURANCA = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};
async function ler(req, limite) { const p = []; let n = 0; for await (const b of req) { n += b.length; if (n > limite) throw new Erro('Conteúdo grande demais', 413); p.push(b); } return Buffer.concat(p); }
async function json(req, limite = 12e6) { const b = await ler(req, limite); if (!b.length) return {}; let o; try { o = JSON.parse(b); } catch { throw new Erro('JSON inválido'); } if (!o || typeof o !== 'object') throw new Erro('JSON inválido'); return o; }

export function criarServidor({ p, feeds, acesso, trabalhador, https = false, hosts = null, proxy = false, maxCurso = 200 }) {
  const tentativas = new Map(), nome = https ? '__Host-panthera' : 'panthera', arquivos = new Map(), m = { pedidos: new Map(), soma: 0, n: 0, faixas: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10].map(x => [x, 0]), curso: 0, recusados: 0 };
  const cookie = (n, t, s, estrito = true) => `${n}=${t}; HttpOnly; SameSite=${estrito ? 'Strict' : 'Lax'}; Path=/${https ? '; Secure' : ''}${s === undefined ? '' : `; Max-Age=${s}`}`;
  const lerCookie = (req, n) => (req.headers.cookie || '').split('; ').find(x => x.startsWith(`${n}=`))?.slice(n.length + 1);
  /* Conta só o que deu errado: um órgão inteiro pode sair pelo mesmo endereço. */
  const vigiar = async (ip, fn) => { const k = Math.floor(Date.now() / 6e4), t = tentativas.get(ip); if (t?.k === k && t.n >= 30) throw new Erro('Muitas tentativas. Espere um minuto.', 429); try { return await fn(); } catch (e) { if (tentativas.size > 20000) tentativas.clear(); const x = tentativas.get(ip); tentativas.set(ip, { k, n: x?.k === k ? x.n + 1 : 1 }); throw e; } };

  const srv = http.createServer(async (req, res) => {
    const t0 = performance.now(), pedido = randomUUID();
    const envia = (c, o, h = {}) => { const b = Buffer.isBuffer(o) || typeof o === 'string' ? o : JSON.stringify(o); res.writeHead(c, { ...SEGURANCA, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Pedido': pedido, ...(https ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}), ...(c === 503 || c === 429 ? { 'Retry-After': c === 429 ? '60' : '2' } : {}), ...h }).end(b); };
    let compat = false, scim = false, rota = '', quem = null; m.curso++;
    res.once('close', () => { m.curso--; const s = (performance.now() - t0) / 1000; if (!/^(api|scim)\//.test(rota)) return; m.n++; m.soma += s; for (const f of m.faixas) if (s <= f[0]) f[1]++; const k = `${req.method}|${res.statusCode}`; m.pedidos.set(k, (m.pedidos.get(k) || 0) + 1); if (s > 2 || res.statusCode >= 500) log('aviso', 'pedido lento ou com erro', { pedido, metodo: req.method, rota: rota.replace(/\d+/g, ':n').slice(0, 80), codigo: res.statusCode, ms: Math.round(s * 1000), usuario: quem }); });
    try {
      const url = new URL(req.url, 'http://x'); rota = decodeURIComponent(url.pathname).replace(/^\/+|\/+$/g, '');
      if (rota === 'saude/vivo') return envia(200, { ok: true });
      if (rota === 'saude/pronto') { if (srv.saindo) return envia(503, { ok: false }); try { await p.banco.um('SELECT 1'); return envia(200, { ok: true }); } catch { return envia(503, { ok: false }); } }
      if (rota === 'metricas') { if (!process.env.TOKEN_METRICAS || resumo(req.headers.authorization || '') !== resumo(`Bearer ${process.env.TOKEN_METRICAS}`)) throw new Erro('Não encontrado', 404); return envia(200, await metricas(), { 'Content-Type': 'text/plain; version=0.0.4' }); }
      /* Impede que outro site aponte o próprio domínio para este servidor. */
      if (hosts && !hosts.includes((req.headers.host || '').replace(/:\d+$/, '').toLowerCase())) throw new Erro('Endereço não permitido', 421);
      const dinamica = /^(api|platformapi|contentapi|ingestao|scim)\//.test(rota);
      /* Acima do limite, recusa rápido em vez de derrubar o banco para todo mundo. */
      if (dinamica && m.curso > maxCurso) { m.recusados++; throw new Erro('Servidor ocupado. Tente de novo em instantes.', 503); }
      const ip = (proxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress;
      if (dinamica) await p.atualizar();
      const c = /^(?:platformapi|api)\/(core\/.*)$/.exec(rota)?.[1] || (rota.startsWith('contentapi/') ? rota : null);
      if (c) { compat = true; const corpo = ['POST', 'PUT'].includes(req.method) ? await json(req) : {}, vai = () => atender({ p, acesso, metodo: req.method, caminho: c, corpo, cab: req.headers, url }); return envia(200, await (c === 'core/security/login' ? vigiar(ip, vai) : vai())); }
      if (rota.startsWith('scim/v2/')) {
        if (!acesso.scim) throw new Erro('Não encontrado', 404); scim = true; await vigiar(ip, async () => acesso.scim.conferir(req.headers.authorization));
        const x = await acesso.scim.atender(req.method, rota.slice(8).split('/'), ['POST', 'PUT', 'PATCH'].includes(req.method) ? await json(req, 5e6).catch(e => { throw e.codigo === 400 ? Object.assign(e, { scimType: 'invalidSyntax' }) : e; }) : null, url.searchParams, `${https ? 'https' : 'http'}://${req.headers.host}/scim/v2`);
        return x.codigo === 204 ? envia(204, '') : envia(x.codigo || 200, x.corpo, { 'Content-Type': 'application/scim+json; charset=utf-8', ...(x.local ? { Location: x.local } : {}) });
      }
      if (rota.startsWith('ingestao/') && req.method === 'POST') {
        const f = p.objeto('feed', rota.slice(9)), t = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1]; if (f?.tipo !== 'webhook' || !f.ativo || !f.token || !t || resumo(t) !== f.token) throw new Erro('Token inválido', 401);
        const corpo = (await ler(req, 12e6)).toString('utf8').replaceAll('\0', ''); if (!corpo.trim()) throw new Erro('Pedido vazio');
        /* Grava na fila e responde: o SIEM não espera o processamento, e nada se perde se o nó cair. */
        await p.enfileirar(p.banco, 'ingestao', { feed: f.id, corpo }); return envia(202, { recebido: true });
      }
      if (rota.startsWith('api/')) {
        const r = rota.slice(4), token = lerCookie(req, nome);
        if (r === 'publico' && req.method === 'GET') return envia(200, { entradas: [acesso.oidc && { nome: acesso.oidc.nome, ir: '/api/oidc/ir' }, acesso.saml && { nome: acesso.saml.nome, ir: '/api/saml/ir' }].filter(Boolean), rede: acesso.ldap?.nome || null });
        if (r === 'oidc/ir' && req.method === 'GET') { const o = await acesso.irOidc(); return envia(302, '', { Location: o.url, 'Set-Cookie': cookie(`${nome}-ida`, encodeURIComponent(o.cookie), 600, false) }); }
        if (r === 'saml/ir' && req.method === 'GET') { const o = await acesso.irSaml(); return envia(302, '', { Location: o.url, 'Set-Cookie': cookie(`${nome}-ida`, encodeURIComponent(o.cookie), 600, false) }); }
        if (r === 'saml/metadados' && req.method === 'GET') return envia(200, await acesso.exigirSaml().descricao(), { 'Content-Type': 'application/samlmetadata+xml; charset=utf-8' });
        if (r === 'saml/volta' && req.method === 'POST') { try { const f = new URLSearchParams((await ler(req, 1e6)).toString('utf8')); return envia(303, '', { Location: `/api/saml/fim?b=${await vigiar(ip, () => acesso.voltaSaml(f.get('SAMLResponse')))}` }); } catch (e) { if (!e.codigo) throw e; return envia(303, '', { Location: `/#/entrar/${encodeURIComponent(e.message)}` }); } }
        if (['oidc/volta', 'saml/fim'].includes(r) && req.method === 'GET') { try { const ck = decodeURIComponent(lerCookie(req, `${nome}-ida`) || ''), t = await vigiar(ip, () => (r === 'saml/fim' ? acesso.fimSaml(url.searchParams.get('b'), ck) : acesso.voltaOidc(url.searchParams, ck))); return envia(200, '<!doctype html><meta http-equiv="refresh" content="0;url=/"><a href="/">Continuar</a>', { 'Content-Type': 'text/html; charset=utf-8', 'Set-Cookie': [cookie(nome, t), cookie(`${nome}-ida`, '', 0, false)] }); } catch (e) { if (!e.codigo) throw e; return envia(302, '', { Location: `/#/entrar/${encodeURIComponent(e.message)}` }); } }
        /* Cabeçalho próprio: outro site não consegue mandar sem permissão do navegador. */
        if (req.method !== 'GET' && req.headers['x-panthera'] !== '1') throw new Erro('Pedido recusado', 403);
        if (r === 'entrar' && req.method === 'POST') { const b = await json(req, 1e4), s = await vigiar(ip, () => acesso.entrar(b.login, b.senha)); return envia(200, { ok: true, segundo: !!s.segundo }, { 'Set-Cookie': cookie(nome, s.token) }); }
        if (r === 'segundo' && req.method === 'POST') { const b = await json(req, 1e4), s = await vigiar(ip, () => acesso.segundo(token, b.codigo)); return envia(200, { ok: true }, { 'Set-Cookie': cookie(nome, s.token) }); }
        if (r === 'sair' && req.method === 'POST') { await acesso.sair(token); return envia(200, { ok: true }, { 'Set-Cookie': cookie(nome, '', 0) }); }
        /* O pulso da tela aberta não conta como uso: a sessão parada termina. */
        const q = await acesso.quem(token, r !== 'pulso'); if (!q) throw new Erro('Entre para continuar', 401);
        const u = p.ficha(q.id); quem = q.id;
        if (q.trocar && !['inicio', 'senha'].includes(r)) throw new Erro('Troque a senha provisória para continuar', 403); if (q.exigeMfa && !['inicio', 'senha', 'mfa'].includes(r)) throw new Erro('Ative o segundo fator para continuar', 403);
        const partes = r.split('/');
        if (partes[0] === 'anexos' && req.method === 'POST') return envia(200, await anexar(p, u, partes[1], partes[2], url.searchParams.get('nome'), await ler(req, 25e6)));
        if (partes[0] === 'anexos' && req.method === 'GET') { const a = await baixar(p, u, partes[1]), img = a.tipo.startsWith('image/') && url.searchParams.has('ver'); return envia(200, a.conteudo, { 'Content-Type': a.tipo, 'Content-Disposition': `${img ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.nome)}` }); }
        const f = achar(req.method, r); if (!f) throw new Erro('Recurso não encontrado', 404);
        const o = await f.f({ p, feeds, acesso, u, quem: q, partes, url, corpo: ['POST', 'PUT'].includes(req.method) ? await json(req, r === 'admin/pacote' && u.admin ? 60e6 : undefined) : {} });
        return Buffer.isBuffer(o?.arquivo) ? envia(200, o.arquivo, { 'Content-Type': o.tipo, 'Content-Disposition': `attachment; filename="${o.nome}"`, ...(o.cortado ? { 'X-Cortado': '1' } : {}) }) : envia(200, o ?? null);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new Erro('Método não permitido', 405);
      const comum = rota.startsWith('motor/comum/'), base = path.join(RAIZ, comum ? 'motor/comum' : 'publico'), arq = path.join(base, comum ? rota.slice(12) : rota || 'index.html');
      if (!arq.startsWith(base + path.sep) || !TIPOS[path.extname(arq)]) throw new Erro('Não encontrado', 404);
      let a = arquivos.get(arq); const st = await fs.promises.stat(arq).catch(() => null); if (!st?.isFile()) throw new Erro('Não encontrado', 404);
      if (!a || a.m !== st.mtimeMs) { const b = await fs.promises.readFile(arq); arquivos.set(arq, a = { b, m: st.mtimeMs, e: `"${resumo(b).slice(0, 24)}"` }); }
      const h = { 'Content-Type': TIPOS[path.extname(arq)], 'Cache-Control': 'no-cache', ETag: a.e };
      return req.headers['if-none-match'] === a.e ? envia(304, '', h) : envia(200, a.b, h);
    } catch (e) {
      const banco = ['ECONNREFUSED', '57P01', '57P03', '53300'].includes(e.code) || /timeout exceeded when trying to connect|Connection terminated/.test(e.message), demorou = e.code === '57014';
      const cod = e instanceof Erro ? e.codigo : e instanceof URIError ? 400 : banco ? 503 : demorou ? 504 : 500, texto = e instanceof Erro ? e.message : banco ? 'Banco de dados indisponível. Tente de novo em instantes.' : demorou ? 'A consulta demorou demais. Use filtros mais específicos.' : `Erro interno. Informe o código ${pedido.slice(0, 8)} ao suporte.`;
      if (cod >= 500) log('erro', 'falha no pedido', { pedido, rota: rota.slice(0, 80), codigo: cod, erro: e.message, pilha: cod === 500 ? e.stack?.split('\n').slice(1, 5).map(x => x.trim()) : undefined });
      if (!res.headersSent && scim) return void envia(cod, Scim.falha(e, cod, texto), { 'Content-Type': 'application/scim+json; charset=utf-8', ...(cod === 401 ? { 'WWW-Authenticate': 'Bearer' } : {}) });
      if (!res.headersSent) envia(cod, compat ? falha({ message: texto, codigo: cod }) : { erro: texto, campos: e.campos, pedido });
    }
  });
  async function metricas() {
    const f = await p.banco.q('SELECT estado,count(*) n,coalesce(extract(epoch FROM now()-min(rodar_em)),0)::float8 atraso FROM fila GROUP BY 1').catch(() => []), g = (n, t, h, ls) => `# HELP ${n} ${h}\n# TYPE ${n} ${t}\n${ls.join('\n')}`, mem = process.memoryUsage();
    return [g('panthera_pedidos_total', 'counter', 'Pedidos por metodo e codigo', [...m.pedidos].map(([k, v]) => { const [a, b] = k.split('|'); return `panthera_pedidos_total{metodo="${a}",codigo="${b}"} ${v}`; })), g('panthera_pedido_segundos', 'histogram', 'Duracao dos pedidos', [...m.faixas.map(([a, b]) => `panthera_pedido_segundos_bucket{le="${a}"} ${b}`), `panthera_pedido_segundos_bucket{le="+Inf"} ${m.n}`, `panthera_pedido_segundos_sum ${m.soma}`, `panthera_pedido_segundos_count ${m.n}`]),
      g('panthera_em_curso', 'gauge', 'Pedidos em andamento', [`panthera_em_curso ${m.curso}`]), g('panthera_recusados_total', 'counter', 'Pedidos recusados por excesso', [`panthera_recusados_total ${m.recusados}`]), g('panthera_fila', 'gauge', 'Tarefas na fila', f.map(x => `panthera_fila{estado="${x.estado}"} ${x.n}`)), g('panthera_fila_atraso_segundos', 'gauge', 'Espera da tarefa mais antiga', [`panthera_fila_atraso_segundos ${Math.max(0, f.find(x => x.estado === 'pendente')?.atraso || 0)}`]),
      g('panthera_tarefas_total', 'counter', 'Tarefas deste no', [`panthera_tarefas_total{resultado="ok"} ${trabalhador?.contas.feitas || 0}`, `panthera_tarefas_total{resultado="falha"} ${trabalhador?.contas.falhas || 0}`]), g('panthera_conexoes', 'gauge', 'Conexoes com o banco', [`panthera_conexoes{estado="total"} ${p.banco.pool.totalCount}`, `panthera_conexoes{estado="ociosa"} ${p.banco.pool.idleCount}`, `panthera_conexoes{estado="espera"} ${p.banco.pool.waitingCount}`]), g('panthera_memoria_bytes', 'gauge', 'Memoria do processo', [`panthera_memoria_bytes ${mem.rss}`])].join('\n') + '\n';
  }
  srv.requestTimeout = 60000; srv.headersTimeout = 15000; srv.keepAliveTimeout = 65000; srv.maxRequestsPerSocket = 0;
  return srv;
}
