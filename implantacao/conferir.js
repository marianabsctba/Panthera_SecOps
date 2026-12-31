/* Confere uma implantação com Docker Compose: login, todos os nós atendendo e queda de um nó sem erro para quem usa. */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split('\n').filter(l => /^\w+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()])), base = 'http://localhost:8150';
const doc = (...a) => execFileSync('docker', ['compose', ...a], { encoding: 'utf8' }).trim(), certo = (c, m) => { if (!c) throw new Error(m); console.log('ok', m); };
const r = await fetch(`${base}/api/entrar`, { method: 'POST', headers: { 'x-panthera': '1' }, body: JSON.stringify({ login: 'admin', senha: env.SENHA_INICIAL }) });
certo(r.ok, 'login do administrador'); const cookie = r.headers.get('set-cookie').split(';')[0];
certo((await fetch(`${base}/metricas`)).status === 404, 'métricas fechadas para fora');
const pede = () => fetch(`${base}/api/inicio`, { headers: { cookie } }).then(x => x.status);
certo((await Promise.all(Array.from({ length: 60 }, pede))).every(s => s === 200), 'sessão vale em qualquer nó');
const nos = doc('ps', '-q', 'app').split('\n'); certo(nos.length >= 2, `${nos.length} nós no ar`);
execFileSync('docker', ['stop', nos[0]]); let ruins = 0; for (let i = 0; i < 60; i++) { if (await pede() !== 200) ruins++; await new Promise(x => setTimeout(x, 50)); }
certo(ruins === 0, 'um nó fora do ar e nenhum pedido falhou'); execFileSync('docker', ['start', nos[0]]);
