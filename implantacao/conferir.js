/* Confere uma implantação com Docker Compose: login, todos os nós atendendo e queda de um nó sem erro para quem usa. */
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
const env = Object.fromEntries(fs.readFileSync('.env', 'utf8').split('\n').filter(l => /^\w+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()])), base = 'http://localhost:8150';
const doc = (...a) => execFileSync('docker', ['compose', ...a], { encoding: 'utf8' }).trim(), certo = (c, m) => { if (!c) throw new Error(m); console.log('ok', m); };
for (let i = 0; i < 60; i++) { if (await fetch(`${base}/saude/pronto`).then(x => x.ok, () => false)) break; await new Promise(x => setTimeout(x, 500)); }
const r = await fetch(`${base}/api/entrar`, { method: 'POST', headers: { 'x-panthera': '1' }, body: JSON.stringify({ login: 'admin', senha: env.SENHA_INICIAL }) });
certo(r.ok, 'login do administrador'); const cookie = r.headers.get('set-cookie').split(';')[0];
certo((await fetch(`${base}/metricas`)).status === 404, 'métricas fechadas para fora');
const pede = () => fetch(`${base}/api/inicio`, { headers: { cookie } }).then(x => x.status);
certo((await Promise.all(Array.from({ length: 60 }, pede))).every(s => s === 200), 'sessão vale em qualquer nó');
const nos = doc('ps', '-q', 'app').split('\n'); certo(nos.length >= 2, `${nos.length} nós no ar`);
/* Gente usando enquanto um nó sai com aviso, volta, e outro é morto sem aviso. */
let total = 0, fim = false; const ruins = {}, lento = [];
const usa = async () => { while (!fim) { const t = Date.now(), s = await pede().catch(e => e.cause?.code || e.message); total++; lento.push(Date.now() - t); if (s !== 200) ruins[s] = (ruins[s] || 0) + 1; await new Promise(x => setTimeout(x, 30)); } }, gente = Array.from({ length: 10 }, usa);
const docker = (...a) => new Promise((ok, no) => execFile('docker', a, e => (e ? no(e) : ok()))), espera = ms => new Promise(x => setTimeout(x, ms));
await espera(1000); await docker('stop', nos[0]); await espera(4000); await docker('start', nos[0]);
for (let i = 0; i < 60 && doc('ps', 'app', '--format', '{{.Health}}').split('\n').some(x => x !== 'healthy'); i++) await espera(1000);
await espera(3000); await docker('kill', nos[1]); await espera(6000); fim = true; await Promise.all(gente);
console.log(`${total} pedidos, o mais lento em ${Math.max(...lento)} ms`, ruins); certo(!Object.keys(ruins).length, 'um nó parado e outro morto: nenhum pedido falhou'); await docker('start', nos[1]);
