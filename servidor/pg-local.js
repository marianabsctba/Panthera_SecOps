/* PostgreSQL de verdade, baixado pelo npm, para demonstração e testes. Não use em produção. */
import fs from 'node:fs';
import net from 'node:net';
import { randomBytes } from 'node:crypto';
const livre = () => new Promise((ok, ruim) => { const s = net.createServer().once('error', ruim).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
export async function subirPostgres(pasta, { persistente = true, opcoes = [] } = {}) {
  const { default: Embutido } = await import('embedded-postgres').catch(() => { throw new Error('Instale as dependências de desenvolvimento: npm install'); });
  const novo = !fs.existsSync(`${pasta}/PG_VERSION`), arqSenha = `${pasta}.senha`;
  if (novo) { fs.mkdirSync(pasta.replace(/[\\/][^\\/]+$/, ''), { recursive: true }); fs.writeFileSync(arqSenha, randomBytes(18).toString('hex'), { mode: 0o600 }); }
  const senha = fs.readFileSync(arqSenha, 'utf8'), endereco = p => `postgres://panthera:${senha}@127.0.0.1:${p}/panthera`;
  /* Se o terminal foi fechado à força, o PostgreSQL pode ter ficado no ar: reaproveita. */
  const antiga = Number(fs.existsSync(`${pasta}/postmaster.pid`) && fs.readFileSync(`${pasta}/postmaster.pid`, 'utf8').split('\n')[3]);
  if (antiga) { const { default: pg } = await import('pg'), c = new pg.Client({ connectionString: endereco(antiga), connectionTimeoutMillis: 3000 }); try { await c.connect(); await c.end(); return { url: endereco(antiga), novo: false, parar: async () => {} }; } catch { /* não está no ar: sobe de novo */ } }
  const porta = await livre();
  const pg = new Embutido({ databaseDir: pasta, user: 'panthera', password: senha, port: porta, persistent: persistente, initdbFlags: ['--encoding=UTF8', '--locale=C'], postgresFlags: ['-c', 'listen_addresses=127.0.0.1', ...opcoes.flatMap(o => ['-c', o])], onLog: () => {}, onError: () => {} });
  if (novo) await pg.initialise(); await pg.start(); if (novo) await pg.createDatabase('panthera');
  return { url: endereco(porta), novo, parar: () => pg.stop() };
}
