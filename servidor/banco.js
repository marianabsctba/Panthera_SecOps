/* PostgreSQL: conexões, migrações e transações com nova tentativa. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { log } from './log.js';

pg.types.setTypeParser(20, Number);
pg.types.setTypeParser(1700, Number);
pg.types.setTypeParser(1184, v => new Date(v).toISOString());
const PASTA = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migracoes');
/* Conflito de serialização, impasse, trava ocupada e queda de conexão: vale tentar de novo. */
const REPETIR = new Set(['40001', '40P01', '55P03']);

export class Banco {
  constructor(url, { max = 20, limiteMs = 30000 } = {}) {
    this.pool = new pg.Pool({ connectionString: url, max, connectionTimeoutMillis: 8000, idleTimeoutMillis: 30000, statement_timeout: limiteMs, idle_in_transaction_session_timeout: 60000, application_name: 'panthera-secops' });
    this.pool.on('error', e => log('erro', 'conexão ociosa perdida', { erro: e.message }));
    /* Conexão em uso que o banco derruba: quem a usa recebe o erro; sem este ouvinte o processo cairia. */
    this.pool.on('connect', c => c.on('error', () => {}));
  }
  async q(texto, valores) { return (await this.pool.query(texto, valores)).rows; }
  async um(texto, valores) { return (await this.q(texto, valores))[0]; }
  async transacao(fn, tentativas = 5) {
    for (let i = 1; ; i++) {
      const c = await this.pool.connect();
      let quebrou = null;
      try {
        await c.query('BEGIN');
        const r = await fn({ q: async (t, v) => (await c.query(t, v)).rows, um: async (t, v) => (await c.query(t, v)).rows[0] });
        await c.query('COMMIT');
        return r;
      } catch (e) {
        await c.query('ROLLBACK').catch(x => { quebrou = x; });
        if (!REPETIR.has(e.code) || i >= tentativas) throw e;
      } finally { c.release(quebrou || undefined); }
      await new Promise(r => setTimeout(r, 15 * 2 ** i + Math.random() * 40));
    }
  }
  /* Um nó por vez aplica as migrações; os outros esperam. */
  async migrar() {
    const c = await this.pool.connect();
    try {
      await c.query('SET statement_timeout=0'); await c.query('SELECT pg_advisory_lock(815001)');
      await c.query('CREATE TABLE IF NOT EXISTS migracoes(nome text PRIMARY KEY, quando timestamptz DEFAULT now())');
      const feitas = new Set((await c.query('SELECT nome FROM migracoes')).rows.map(x => x.nome));
      for (const f of fs.readdirSync(PASTA).filter(x => x.endsWith('.sql')).sort()) {
        if (feitas.has(f)) continue;
        await c.query('BEGIN');
        try { await c.query(fs.readFileSync(path.join(PASTA, f), 'utf8')); await c.query('INSERT INTO migracoes(nome) VALUES($1)', [f]); await c.query('COMMIT'); } catch (e) { await c.query('ROLLBACK'); throw e; }
      }
    } finally { await c.query('SELECT pg_advisory_unlock(815001)').catch(() => {}); c.release(true); }
  }
  fechar() { return this.pool.end(); }
}
