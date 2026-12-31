/* Monta um nó: banco, plataforma, feeds, trabalhador e HTTP. */
import { Banco } from './banco.js';
import { Plataforma } from '../motor/plataforma.js';
import { Feeds } from '../motor/feeds.js';
import { Trabalhador } from './trabalhador.js';
import { Acesso } from './acesso.js';
import { criarCorreio } from './correio.js';
import { conectar } from './conectores.js';
import { criarServidor } from './http.js';
import { instalar } from '../conteudo/instalar.js';

export async function criarNo(url, { conexoes = 20, tarefas = 4, instalarSe = true, env = process.env, ...http } = {}) {
  const banco = new Banco(url, { max: conexoes }), p = new Plataforma(banco), feeds = new Feeds(p, { conectar }), acesso = new Acesso(p, env);
  p.correio = criarCorreio(env);
  await banco.migrar(); await p.atualizar();
  let nova = false;
  if (instalarSe && !p.apps.size) nova = await p.mudarMeta(async t => { if (p.apps.size) return false; await instalar(p, t); return true; });
  const trabalhador = new Trabalhador(p, feeds, { simultaneas: tarefas, correio: p.correio }), srv = criarServidor({ p, feeds, acesso, trabalhador, ...http });
  return { banco, p, feeds, acesso, trabalhador, srv, nova, async parar() { srv.saindo = true; await trabalhador.parar(); await new Promise(r => { srv.close(r); srv.closeIdleConnections(); setTimeout(() => { srv.closeAllConnections(); r(); }, 10000).unref(); }); await banco.fechar(); } };
}
