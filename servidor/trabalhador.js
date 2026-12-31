/* Trabalhador da fila. Todo nó roda um; a trava com prazo devolve a tarefa se o nó cair no meio. */
import { setTimeout as espera } from 'node:timers/promises';
import { executar } from '../motor/relatorios.js';
import { csv } from '../motor/planilha.js';
import { DE_FORA } from '../motor/feeds.js';
import { log } from './log.js';

const TRAVA_MIN = 10, MAX = 8;
export class Trabalhador {
  constructor(p, feeds, { simultaneas = 4, correio = null } = {}) { Object.assign(this, { p, feeds, simultaneas, correio, vivo: false, contas: { feitas: 0, falhas: 0 }, curso: new Set() }); }
  iniciar() { this.vivo = true; this.lacos = [...Array.from({ length: this.simultaneas }, () => this.laco()), this.relogio()]; }
  async parar() { this.vivo = false; await Promise.race([Promise.allSettled(this.lacos || []), espera(15000, null, { ref: false })]); }
  async laco() {
    while (this.vivo) {
      let fez = false;
      try { fez = await this.uma(); } catch (e) { log('erro', 'fila indisponível', { erro: e.message }); await espera(2000); }
      if (!fez) await espera(300 + Math.random() * 400);
    }
  }
  async uma() {
    const j = await this.p.banco.um(`UPDATE fila SET estado='rodando', trava_ate=now()+interval '${TRAVA_MIN} minutes', tentativas=tentativas+1, chave=NULL WHERE id=(SELECT id FROM fila WHERE (estado='pendente' AND rodar_em<=now()) OR (estado='rodando' AND trava_ate<now()) ORDER BY rodar_em,id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`);
    if (!j) return false;
    try {
      await this.p.atualizar();
      await this.fazer(j.tipo, j.dados);
      await this.p.banco.q('DELETE FROM fila WHERE id=$1', [j.id]); this.contas.feitas++;
    } catch (e) {
      this.contas.falhas++;
      const morta = j.tentativas >= MAX;
      log(morta ? 'erro' : 'aviso', 'tarefa falhou', { tipo: j.tipo, id: j.id, tentativa: j.tentativas, erro: e.message });
      await this.p.banco.q(`UPDATE fila SET estado=$2, erro=$3, trava_ate=NULL, rodar_em=now()+($4||' seconds')::interval WHERE id=$1`, [j.id, morta ? 'morta' : 'pendente', String(e.message).slice(0, 1000), String(Math.min(3600, 5 * 3 ** j.tentativas))]);
    }
    return true;
  }
  async fazer(tipo, d) {
    const p = this.p, S = p.constructor.SISTEMA;
    switch (tipo) {
      case 'ingestao': await this.feeds.rodar(d.feed, d.corpo).catch(e => { if (e.codigo) return; throw e; }); return;
      case 'feed': { const f = p.objeto('feed', d.feed); if (!f?.ativo) return; if (f.tipo === 'copia' && d.registro) await p.trabalhar(S, async w => w.copiar(f, await w.pegar(d.registro, { travar: true }))); else await this.feeds.rodar(d.feed).catch(e => log('aviso', 'feed falhou', { feed: d.feed, erro: e.message })); return; }
      case 'recalcular': for (const id of d.ids) await p.trabalhar(S, w => w.recalcular(id)); return;
      /* Percorre a tabela em fatias; cada fatia agenda a próxima, então uma queda não perde o ponto. */
      case 'reprocessar': return this.fatia('app=$2', [d.app], d, 'reprocessar', { app: d.app }, true);
      case 'relogio': return this.fatia('relogio', [], d, 'relogio', {}, false);
      case 'email': if (this.correio) await this.correio.enviar(d); return;
      case 'assinatura': return this.assinatura(d.id);
      case 'faxina': await p.banco.q('DELETE FROM idas WHERE vence < now()'); await p.banco.q("DELETE FROM sessoes WHERE vista < now()-interval '3 days'"); await p.banco.q("DELETE FROM execucoes WHERE quando < now()-interval '90 days'"); await p.banco.q("DELETE FROM avisos WHERE lido AND quando < now()-interval '180 days'"); return;
      default: throw new Error(`Tarefa desconhecida: ${tipo}`);
    }
  }
  async fatia(onde, par, d, tipo, extra, sempre) {
    const ids = (await this.p.banco.q(`SELECT id FROM registros WHERE id>$1 AND ${onde} ORDER BY id LIMIT 200`, [d.depois || 0, ...par])).map(x => x.id);
    for (const id of ids) await this.p.trabalhar(this.p.constructor.SISTEMA, w => w.recalcular(id, { sempre }));
    if (ids.length === 200) await this.p.enfileirar(this.p.banco, tipo, { ...extra, depois: ids.at(-1) });
  }
  async assinatura(id) {
    const a = this.p.objeto('assinatura', id), rel = a && this.p.objeto('relatorio', a.relatorio), eu = a && this.p.usuarios.get(a.dono);
    if (!rel || !eu?.ativo || !eu.email || !this.correio) return;
    /* Roda com o acesso de quem assinou, no momento do envio. */
    const r = await executar(this.p.ler(a.dono), rel, { tamanho: 5000, max: 5000 });
    await this.correio.enviar({ para: eu.email, assunto: `Relatório: ${rel.nome}`, corpo: `${r.tipo === 'numero' ? `Valor: ${r.valor}` : `${r.total} registros.`}\nO arquivo segue anexo.`, anexo: { nome: `${rel.nome}.csv`, texto: csv(r) } });
  }
  /* Um nó por vez agenda o que está na hora; a chave impede tarefa repetida. */
  async relogio() {
    while (this.vivo) {
      try {
        await this.p.atualizar();
        await this.p.banco.transacao(async t => {
          if (!(await t.um('SELECT pg_try_advisory_xact_lock(815010) ok')).ok) return;
          const feitos = new Map((await t.q("SELECT chave,valor FROM config WHERE chave LIKE 'agenda:%'")).map(x => [x.chave.slice(7), Date.parse(x.valor)])), agora = Date.now();
          const vence = async (nome, min, tipo, dados) => { if (agora - (feitos.get(nome) || 0) < min * 6e4) return; await this.p.enfileirar(t, tipo, dados, nome); await t.q('INSERT INTO config VALUES($1,$2) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor', [`agenda:${nome}`, new Date(agora).toISOString()]); };
          await vence('relogio', 5, 'relogio', { depois: 0 }); await vence('faxina', 1440, 'faxina', {});
          for (const f of this.p.listar('feed')) if (f.ativo && f.intervalo && ['http', 'rss', ...DE_FORA].includes(f.tipo)) await vence(`feed:${f.id}`, Math.max(1, f.intervalo), 'feed', { feed: f.id });
          for (const a of this.p.listar('assinatura')) await vence(`assinatura:${a.id}`, a.frequencia === 'semanal' ? 10080 : 1440, 'assinatura', { id: a.id });
        });
      } catch (e) { log('erro', 'agenda falhou', { erro: e.message }); }
      for (let i = 0; i < 20 && this.vivo; i++) await espera(1000);
    }
  }
}
