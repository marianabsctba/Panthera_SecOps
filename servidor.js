/* Panthera SecOps. Uso: node servidor.js [--demo]. Variáveis de ambiente em docs/operacao.md */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarNo } from './servidor/iniciar.js';
import { aleatorio } from './servidor/acesso.js';
import { log } from './servidor/log.js';

const env = process.env, demo = process.argv.includes('--demo'), porta = +(env.PORTA || 8150), endereco = env.ENDERECO || '127.0.0.1', local = ['127.0.0.1', 'localhost', '::1'].includes(endereco);
let url = env.DATABASE_URL, pg;
if (demo) { const { subirPostgres } = await import('./servidor/pg-local.js'); pg = await subirPostgres(path.join(path.dirname(fileURLToPath(import.meta.url)), 'dados', 'demonstracao')); url = pg.url; const k = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dados', 'chave-demonstracao'); if (!fs.existsSync(k)) fs.writeFileSync(k, aleatorio(32), { mode: 0o600 }); env.CHAVE_SEGREDOS ||= fs.readFileSync(k, 'utf8'); }
if (!url) { console.error('Defina DATABASE_URL (postgres://usuario:senha@servidor/banco) ou use: npm run demo'); process.exit(1); }
const no = await criarNo(url, { conexoes: +(env.CONEXOES || 20), tarefas: +(env.TAREFAS ?? 4), https: env.HTTPS === '1', proxy: env.PROXY === '1', maxCurso: +(env.MAX_PEDIDOS || 200), hosts: env.HOSTS?.toLowerCase().split(',').map(x => x.trim()) || (local ? ['localhost', '127.0.0.1', '[::1]'] : null) });
if (!await no.banco.um('SELECT 1 FROM usuarios LIMIT 1')) {
  const senha = env.SENHA_INICIAL || aleatorio(12);
  if (demo) { console.log('Criando a organização fictícia…'); await (await import('./conteudo/demonstracao.js')).demonstrar(no, senha); }
  /* Dois nós podem subir juntos no banco vazio: quem chega depois encontra o login pronto. */
  else try { await no.acesso.criarUsuario({ login: 'admin', nome: 'Administração', senha, grupos: ['administradores'], trocar: true }); } catch (e) { if (!await no.banco.um('SELECT 1 FROM usuarios LIMIT 1')) throw e; }
  console.log(demo ? '\nLogins: admin, bianca.n1, caio.n1, davi.n2, elis.coord, gabi.gerente, heitor.ciso, iara.juridico, joana.rh, lia.compliance, nina.suporte, oto.auditor' : '\nLogin: admin');
  if (!env.SENHA_INICIAL) console.log(`Senha${demo ? ' de todos' : ' provisória'}: ${senha}\nGuarde agora: ela não aparece de novo.\n`);
}
no.srv.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `A porta ${porta} já está em uso. Escolha outra com PORTA.` : e); process.exit(1); });
no.srv.listen(porta, endereco, () => { log('info', 'no ar', { endereco: `http://${local ? 'localhost' : endereco}:${porta}`, demo }); if (!local && env.HTTPS !== '1') log('aviso', 'aberto na rede sem HTTPS: coloque um proxy com TLS na frente e use HTTPS=1'); });
if (+(env.TAREFAS ?? 4) > 0) no.trabalhador.iniciar();
let saindo = false;
const fim = async () => { if (saindo) return; saindo = true; log('info', 'encerrando'); await no.parar(); await pg?.parar(); process.exit(0); };
process.on('SIGINT', fim); process.on('SIGTERM', fim);
process.on('unhandledRejection', e => log('erro', 'promessa sem tratamento', { erro: e?.message }));
