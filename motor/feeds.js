/* Alimentação de dados: traz de fora (HTTP, RSS, arquivo, webhook, FTP, e-mail, banco) ou copia de uma aplicação para outra. */
import { avaliar, vazio } from './comum/condicoes.js';
import { arr, Erro } from './base.js';

export const pegar = (o, caminho) => String(caminho).split('.').reduce((x, k) => (x && typeof x === 'object' && Object.hasOwn(x, k) ? x[k] : undefined), o);

export function lerCsv(t) {
  t = t.replace(/^\uFEFF/, '');
  const sep = (t.split('\n')[0].match(/;/g) || []).length >= (t.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  const linhas = [[]]; let c = '', aspas = false;
  for (let i = 0; i < t.length; i++) {
    const x = t[i];
    if (aspas) { if (x === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else aspas = false; } else c += x; continue; }
    if (x === '"') aspas = true;
    else if (x === sep) { linhas.at(-1).push(c); c = ''; }
    else if (x === '\n') { linhas.at(-1).push(c); c = ''; linhas.push([]); }
    else if (x !== '\r') c += x;
  }
  if (c || linhas.at(-1).length) linhas.at(-1).push(c); else linhas.pop();
  const [cab, ...r] = linhas;
  return r.filter(l => l.some(Boolean)).map(l => Object.fromEntries(cab.map((k, i) => [k.trim(), l[i] ?? ''])));
}
export function lerRss(x) {
  const limpa = s => s?.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, '$1').replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  return [...x.matchAll(/<(item|entry)[\s>]([\s\S]*?)<\/\1>/g)].map(([, , b]) => {
    const g = n => limpa(new RegExp(`<${n}[^>]*>([\\s\\S]*?)</${n}>`).exec(b)?.[1]);
    return { titulo: g('title'), link: g('link') || /<link[^>]*href="([^"]+)"/.exec(b)?.[1], descricao: g('description') || g('summary') || g('content'), data: g('pubDate') || g('updated') || g('published'), id: g('guid') || g('id') || g('link') };
  });
}
export function interpretar(corpo, formato, raiz) {
  if (formato === 'csv') return lerCsv(corpo);
  if (formato === 'rss') return lerRss(corpo);
  let j;
  try { j = JSON.parse(corpo); } catch { const l = corpo.trim().split('\n').filter(Boolean); try { j = l.map(x => JSON.parse(x)); } catch { throw new Erro('O conteúdo não é um JSON válido'); } }
  if (raiz) j = pegar(j, raiz);
  if (j === undefined) throw new Erro(`O caminho "${raiz}" não existe na resposta`);
  return Array.isArray(j) ? j : [j];
}
/* Aplica o mapa: de -> para, com tradução, faixas numéricas e valor padrão. */
export function mapear(mapa, item) {
  const r = {};
  for (const m of mapa) {
    let v = m.modelo ? m.modelo.replace(/\{([^}]+)\}/g, (_, k) => pegar(item, k) ?? '') : m.de === '_tudo' ? item : pegar(item, m.de);
    if (m.faixas) v = m.faixas.find(([min]) => Number(v) >= min)?.[1];
    if (m.traduz) v = Object.hasOwn(m.traduz, String(v)) ? m.traduz[String(v)] : undefined;
    if (vazio(v)) v = m.padrao;
    if (v && typeof v === 'object' && !m.bruto) v = JSON.stringify(v, null, 1);
    if (!vazio(v)) r[m.para] = v;
  }
  return r;
}

/* Estes leem de outro servidor em lotes, lembram onde pararam e exigem a chave: repetir um lote não pode duplicar. */
export const DE_FORA = ['ftp', 'email', 'banco', 'js'], RODADA_MS = 3e5;
const SIS = p => p.constructor.SISTEMA;

export class Feeds {
  constructor(p, { buscar = fetch, conectar } = {}) { this.p = p; this.buscar = buscar; this.conectar = conectar; }
  feed(id) { const f = this.p.objeto('feed', id); if (!f) throw new Erro('Feed não encontrado', 404); return f; }
  async rodar(id, conteudo) {
    const f = this.feed(id), t0 = Date.now();
    if (f.tipo === 'copia') return this.copiarTodos(f); if (DE_FORA.includes(f.tipo)) return this.rodarFora(f, t0);
    try {
      let corpo = conteudo;
      if (corpo === undefined) {
        if (!['http', 'rss'].includes(f.tipo)) throw new Erro('Este feed só recebe dados enviados');
        const url = new URL(f.url);
        if (!['http:', 'https:'].includes(url.protocol)) throw new Erro('Use um endereço http ou https');
        const r = await this.buscar(url, { headers: f.cabecalhos || {}, redirect: 'error', signal: AbortSignal.timeout(20000) });
        if (!r.ok) throw new Erro(`A origem respondeu ${r.status}`);
        /* Lê em pedaços para parar antes de encher a memória. */
        const ps = []; let n = 0;
        for await (const b of r.body) { n += b.length; if (n > 20e6) throw new Erro('A resposta passa de 20 MB'); ps.push(b); }
        corpo = Buffer.concat(ps).toString('utf8');
      }
      return await this.anotar(id, t0, await this.receber(f, interpretar(corpo, f.tipo === 'rss' ? 'rss' : f.formato || 'json', f.raiz)));
    } catch (e) { await this.anotar(id, t0, { lidos: 0, criados: 0, atualizados: 0, falhas: 1, erros: [e.message] }); throw e; }
  }
  async rodarFora(f, t0) {
    const b = this.p.banco, alvo = JSON.stringify([f.tipo, f.conexao]), r = { lidos: 0, criados: 0, atualizados: 0, ignorados: 0, falhas: 0, erros: [] }; let mais = false;
    /* Um nó por vez. Se ele cair, o prazo vence e outro assume; a vez impede que o antigo grave por cima. */
    const e = await b.um("INSERT INTO feed_estado(feed,ocupado,vez) VALUES($1,now()+interval '10 minutes',1) ON CONFLICT(feed) DO UPDATE SET ocupado=excluded.ocupado, vez=feed_estado.vez+1 WHERE feed_estado.ocupado IS NULL OR feed_estado.ocupado<now() RETURNING dados,vez", [f.id]); if (!e) throw new Erro('Este feed já está rodando', 409);
    const estado = e.dados.alvo === alvo ? e.dados : { alvo, leitura: {} }, grava = async () => { if (!await b.um("UPDATE feed_estado SET dados=$2, ocupado=now()+interval '10 minutes' WHERE feed=$1 AND vez=$3 RETURNING feed", [f.id, estado, e.vez])) throw new Erro('Outro nó assumiu este feed', 409); };
    try {
      for await (const l of this.conectar(f, estado.leitura)) {
        if (l.mais) { mais = true; break; } if (l.aviso) { r.erros.push(l.aviso); continue; } if (l.registro) { r.erros.push(...l.registro.map(x => `registro: ${x}`)); continue; }
        const x = l.erro ? { lidos: 0, criados: 0, atualizados: 0, ignorados: 0, falhas: 1, erros: [l.erro] } : await this.receber(f, l.itens); for (const k of ['lidos', 'criados', 'atualizados', 'ignorados', 'falhas']) r[k] += x[k]; r.ignorados += l.ignorados || 0; r.erros.push(...x.erros.map(m => (l.erro ? m : `${l.origem}, ${m}`)));
        if (await l.feito(x.falhas)) r.erros.push(`${l.origem}: não deu certo em várias tentativas e não será lido de novo`); await grava(); if (Date.now() - t0 > RODADA_MS) { mais = true; break; }
      }
      await grava();
    } catch (x) { r.falhas++; r.erros.push(x.message); await this.anotar(f.id, t0, r); throw x; } finally { await b.q('UPDATE feed_estado SET ocupado=NULL WHERE feed=$1 AND vez=$2', [f.id, e.vez]).catch(() => {}); }
    if (mais) await this.p.enfileirar(b, 'feed', { feed: f.id }, `feed:${f.id}`); return this.anotar(f.id, t0, r);
  }
  /* Mostra o que viria, sem gravar nem marcar nada como lido. */
  async provar(f) { const itens = []; let registro; if (!DE_FORA.includes(f.tipo)) throw new Erro('Este tipo de feed não tem teste'); for await (const l of this.conectar(f, {}, { teste: true })) { if (l.erro || l.aviso) throw new Erro(l.erro || l.aviso); if (l.mais) break; if (l.registro) { registro = l.registro; continue; } itens.push(...l.itens.slice(0, 3)); if (itens.length >= 3) break; } return { itens: itens.slice(0, 3), registro, campos: [...new Set(itens.flatMap(x => (x && typeof x === 'object' ? Object.keys(x) : [])))] }; }
  async anotar(id, t0, r) {
    const estado = r.falhas ? (r.criados + r.atualizados ? 'parcial' : 'falhou') : 'ok';
    if (id) await this.p.banco.q('INSERT INTO execucoes(feed,quando,ms,estado,lidos,criados,atualizados,falhas,detalhe) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)', [id, new Date().toISOString(), Date.now() - t0, estado, r.lidos, r.criados, r.atualizados, r.falhas, (r.erros || []).slice(0, 20).join('\n')]);
    return { ...r, estado };
  }
  /* Cada item tem a própria transação: um item ruim não derruba os outros. */
  async receber(f, itens, { quem = SIS(this.p), agora } = {}) {
    const p = this.p, app = p.app(f.alvo), r = { lidos: itens.length, criados: 0, atualizados: 0, ignorados: 0, falhas: 0, erros: [] };
    if (itens.length > 50000) throw new Erro('Envie no máximo 50.000 itens por vez');
    for (const [i, item] of itens.entries()) {
      try {
        if (f.filtro?.condicoes?.length && !avaliar(f.filtro, k => pegar(item, k), {})) { r.ignorados++; continue; }
        const v = mapear(f.mapa, item);
        r[await p.trabalhar(quem, async w => {
          const norm = {};
          for (const [k, x] of Object.entries(v)) { const c = app.por.get(k); if (!c) throw new Erro(`Campo de destino desconhecido: ${k}`); norm[k] = c.tipo === 'ref' && !Array.isArray(x) && Number.isNaN(Number(x)) ? await this.porTitulo(w, c, x) : w.normalizar(c, x); }
          const chave = f.chave?.length && f.chave.every(k => !vazio(norm[k])) ? Object.fromEntries(f.chave.map(k => [k, norm[k]])) : null;
          if (!chave && DE_FORA.includes(f.tipo)) throw new Erro('falta o valor que identifica o registro');
          let ex = null;
          if (chave) {
            /* Dois nós com o mesmo item: o segundo espera e encontra o registro do primeiro. */
            await w.trancar(`feed:${app.id}:${JSON.stringify(chave)}`);
            ex = (await w.t.um('SELECT id FROM registros WHERE app=$1 AND dados @> $2 ORDER BY id LIMIT 1', [app.id, chave]))?.id;
          }
          if ((ex && f.politica === 'criar') || (!ex && f.politica === 'atualizar')) return 'ignorados';
          const g = await w.salvar(app.id, ex, norm, { origem: `feed: ${f.nome}`, exigir: !ex });
          if (!ex && f.agregar) await this.agregar(w, f.agregar, g);
          return ex ? 'atualizados' : 'criados';
        }, { agora })]++;
      } catch (e) { r.falhas++; if (r.erros.length < 20) r.erros.push(`item ${i + 1}: ${e.message}`); }
    }
    return r;
  }
  async porTitulo(w, c, nome) { const l = (await w.t.q('SELECT id,app,leitores FROM registros WHERE app=$1 AND lower(titulo)=$2 ORDER BY id LIMIT 5', [c.alvo, String(nome).toLowerCase()])).find(x => w.p.ve(w.u, x)); return l ? [l.id] : null; }
  /* Junta o alerta a um incidente aberto com a mesma assinatura, ou abre outro. */
  async agregar(w, g, alerta) {
    if (g.minimo && !avaliar(g.minimo, k => w.valor(alerta, k), {})) return;
    const mesma = Object.fromEntries(g.por.filter(k => !vazio(alerta.v[k])).map(k => [k, alerta.v[k]]));
    await w.trancar(`agregar:${alerta.app}:${JSON.stringify(g.por.map(k => alerta.v[k] ?? null))}`);
    const cand = await w.t.q(`SELECT DISTINCT i.id FROM registros a JOIN vinculos v ON v.de=a.id AND v.campo=$1 JOIN registros i ON i.id=v.para WHERE a.app=$2 AND a.dados @> $3 AND a.criado >= $4 AND a.id<>$5 ORDER BY i.id DESC LIMIT 10`, [g.campo, alerta.app, mesma, new Date(w.agora - (g.janelaHoras || 24) * 36e5).toISOString(), alerta.id]);
    let id = null;
    for (const c of cand) { const inc = await w.pegar(c.id, { travar: true }); if (avaliar(g.aberto, k => w.valor(inc, k), {})) { id = inc.id; break; } }
    id ??= (await w.salvar(g.destino, null, Object.fromEntries(Object.entries(g.mapa).map(([para, de]) => [para, de.startsWith('=') ? de.slice(1) : w.valor(alerta, de)]).filter(([, v]) => !vazio(v))), { origem: 'agregação de alertas' })).id;
    await w.salvar(null, alerta.id, { [g.campo]: [id], ...(g.marcar || {}) }, { origem: 'agregação de alertas' });
  }
  async copiarTodos(f) {
    const t0 = Date.now(); let c = 0, d = 0, n = 0, apos = 0;
    for (;;) {
      const ids = (await this.p.banco.q('SELECT id FROM registros WHERE app=$1 AND id>$2 ORDER BY id LIMIT 100', [f.gatilho.app, apos])).map(x => x.id);
      if (!ids.length) break;
      for (const id of ids) { const x = await this.p.trabalhar(SIS(this.p), async w => w.copiar(f, await w.pegar(id, { travar: true }))); c += x.criados; d += x.dispensados; n++; }
      apos = ids.at(-1);
    }
    return this.anotar(f.id, t0, { lidos: n, criados: c, atualizados: d, falhas: 0 });
  }
}
