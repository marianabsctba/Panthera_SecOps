/* Cada arquivo de teste ganha um banco PostgreSQL próprio e vazio. */
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { criarNo } from '../servidor/iniciar.js';

process.env.LOG = 'nenhum'; process.env.CHAVE_SEGREDOS ||= randomBytes(24).toString('hex');
export const SENHA = randomBytes(12).toString('hex');
export async function banco() {
  if (process.env.DATABASE_URL_TESTE) {
    const nome = `t_${randomBytes(6).toString('hex')}`, c = new pg.Client(process.env.DATABASE_URL_TESTE); await c.connect(); await c.query(`CREATE DATABASE ${nome}`); await c.end();
    const u = new URL(process.env.DATABASE_URL_TESTE); u.pathname = `/${nome}`; return { url: u.href, parar: async () => {} };
  }
  const { subirPostgres } = await import('../servidor/pg-local.js'), base = fs.mkdtempSync(path.join(os.tmpdir(), 'panthera-')), p = await subirPostgres(path.join(base, 'pg'), { persistente: false, opcoes: ['fsync=off', 'full_page_writes=off', 'synchronous_commit=off'] });
  return { url: p.url, parar: async () => { await p.parar();
    /* No Windows o PostgreSQL ainda segura arquivos por instantes depois de parar. */
    try { fs.rmSync(base, { recursive: true, force: true, maxRetries: 12, retryDelay: 150 }); } catch (e) { console.warn(`Pasta temporária não apagada: ${base} (${e.code})`); } } };
}
export async function ambiente({ nos = 1, http = false, trabalhar = false, env } = {}) {
  const b = await banco(), ns = []; try { return await preparar(b, ns, { nos, http, trabalhar, env }); } catch (e) { /* Sem isto o PostgreSQL ficaria no ar e a suíte travaria em vez de falhar. */ for (const n of ns) await n.parar().catch(() => {}); await b.parar(); throw e; }
}
async function preparar(b, ns, { nos, http, trabalhar, env }) {
  for (let i = 0; i < nos; i++) ns.push(await criarNo(b.url, { conexoes: 12, env: env || {}, hosts: ['127.0.0.1'] }));
  const [no] = ns, id = {}; for (const [login, ...grupos] of [['admin', 'administradores'], ['ana', 'n1'], ['bia', 'n1'], ['davi', 'n2'], ['elis', 'coordenacao'], ['gabi', 'gestao_soc'], ['iara', 'juridico'], ['lia', 'compliance'], ['nina', 'helpdesk'], ['oto', 'auditoria']]) id[login] = await no.acesso.criarUsuario({ login, nome: login[0].toUpperCase() + login.slice(1), senha: SENHA, grupos });
  for (const n of ns) await n.p.atualizar(); if (http) for (const n of ns) { await new Promise(r => n.srv.listen(0, '127.0.0.1', r)); n.base = `http://127.0.0.1:${n.srv.address().port}`; } if (trabalhar) for (const n of ns) n.trabalhador.iniciar();
  return { no, nos: ns, id, banco: no.banco, url: b.url, fim: async () => { for (const n of ns) await n.parar(); await b.parar(); } };
}
export async function cliente(base, login, senha = SENHA) {
  let cookie = ''; const pede = async (m, c, corpo, cab = {}) => { const r = await fetch(`${base}/api/${c}`, { method: m, headers: { cookie, ...(m === 'GET' ? {} : { 'x-panthera': '1', 'content-type': 'application/json' }), ...cab }, body: m === 'GET' ? undefined : typeof corpo === 'string' || Buffer.isBuffer(corpo) ? corpo : JSON.stringify(corpo || {}) }), t = await r.text(); const s = r.headers.get('set-cookie'); if (s) cookie = s.split(';')[0]; let j; try { j = JSON.parse(t); } catch { j = t; } return { s: r.status, j, h: r.headers }; };
  if (login) await pede('POST', 'entrar', { login, senha }); return pede;
}
export const esperar = async (fn, ms = 15000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error('Demorou demais'); await new Promise(r => setTimeout(r, 60)); } };
export const alerta = (k, o = {}) => ({ id: `w-${k}`, timestamp: new Date().toISOString(), rule: { id: o.regra || '5710', level: o.nivel ?? 12, description: o.titulo || 'Tentativas de acesso' }, agent: { name: o.maquina || 'srv-1', ip: '192.0.2.1' }, data: { srcip: '203.0.113.9' }, decoder: { name: 'sshd' } });
