/* Leitura de dados em outros servidores: arquivos (SFTP, FTPS, FTP), caixa de e-mail (IMAP) e bancos (PostgreSQL, MySQL, SQL Server, Oracle).
   Cada leitor entrega lotes. O feed grava o lote e só então chama feito(), que marca o que já foi lido: uma queda repete, mas não perde. */
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import { Writable } from 'node:stream';
import { Erro } from '../motor/base.js';
import { interpretar } from '../motor/feeds.js';
import { guardar, abrir } from './acesso.js';
import { lerHosts, rodarCodigo, TETO } from './roteiro.js';

export const LIMITES = { arquivo: 20e6, arquivos: 200, mensagem: 25e6, mensagens: 500, linhas: 20000, tentativas: 5, consultaMs: 120000 };
const PORTAS = { sftp: 22, ftps: 21, ftpsi: 990, ftp: 21, imaps: 993, starttls: 143, imap: 143, postgres: 5432, mysql: 3306, sqlserver: 1433, oracle: 1521 };
const texto = (v, nome, { max = 300, vazio = false } = {}) => { v = v === undefined || v === null ? '' : String(v).trim(); if ((!v && !vazio) || v.length > max || /[\0\r\n]/.test(v)) throw new Erro(`Informe ${nome}`); return v; };
const um = (v, l, nome) => { if (!l.includes(v)) throw new Erro(`Escolha ${nome}`); return v; };

/* ---------- configuração ---------- */
export function validar(f) {
  if (f.tipo === 'js') return validarCodigo(f.conexao || {});
  const c = f.conexao || {}, r = { servidor: texto(c.servidor, 'o servidor', { max: 255 }), usuario: texto(c.usuario, 'o usuário') }; if (!/^[A-Za-z0-9._:-]+$/.test(r.servidor)) throw new Erro('O servidor deve ser só o nome ou o IP, sem endereço completo');
  const porta = p => { const n = c.porta === undefined || c.porta === null || c.porta === '' ? PORTAS[p] : Number(c.porta); if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Erro('A porta vai de 1 a 65535'); return n; };
  if (f.tipo === 'ftp') {
    r.protocolo = um(c.protocolo, ['sftp', 'ftps', 'ftpsi', 'ftp'], 'o protocolo'); r.porta = porta(r.protocolo); r.pasta = texto(c.pasta || '.', 'a pasta', { max: 1000 }); r.padrao = texto(c.padrao || '*', 'o nome dos arquivos', { max: 100 }); if (r.padrao.split('*').length > 6) throw new Erro('Use até 5 asteriscos no nome dos arquivos');
    r.depois = um(c.depois || 'manter', ['manter', 'mover', 'apagar'], 'o que fazer depois de ler'); if (r.depois === 'mover') { r.destino = texto(c.destino, 'a pasta de destino', { max: 1000 }); if (r.destino.replace(/\/+$/, '') === r.pasta.replace(/\/+$/, '')) throw new Erro('A pasta de destino precisa ser outra'); }
    if (r.protocolo === 'sftp') { r.impressao = texto(c.impressao, '', { vazio: true }).replace(/=+$/, ''); if (r.impressao && !/^SHA256:[A-Za-z0-9+/]{43}$/.test(r.impressao)) throw new Erro('A impressão digital do servidor começa com SHA256: e tem mais 43 caracteres'); }
  } else if (f.tipo === 'email') {
    r.seguranca = um(c.seguranca || 'imaps', ['imaps', 'starttls', 'imap'], 'a segurança'); r.porta = porta(r.seguranca); r.pasta = texto(c.pasta || 'INBOX', 'a pasta'); r.le = um(c.le || 'mensagem', ['mensagem', 'anexos'], 'o que ler'); if (r.le === 'anexos') r.padrao = texto(c.padrao || '*', 'o nome dos anexos', { max: 100 });
    r.depois = um(c.depois || 'manter', ['manter', 'lida', 'mover'], 'o que fazer depois de ler'); if (r.depois === 'mover') r.destino = texto(c.destino, 'a pasta de destino'); r.desde = texto(c.desde, '', { vazio: true }); if (r.desde && !/^\d{4}-\d\d-\d\d$/.test(r.desde)) throw new Erro('Informe a data inicial');
    r.remetentes = String(c.remetentes || '').split(/[\s,;]+/).map(x => x.toLowerCase()).filter(Boolean).slice(0, 200);
    r.entrada = um(c.entrada || 'senha', ['senha', 'oauth'], 'a forma de entrar'); if (r.entrada === 'oauth') { r.urlToken = texto(c.urlToken, 'o endereço do token', { max: 1000 }); if (!/^https:\/\//.test(r.urlToken) && !/^http:\/\/127\.0\.0\.1[:/]/.test(r.urlToken)) throw new Erro('O endereço do token precisa ser HTTPS'); r.cliente = texto(c.cliente, 'o identificador do cliente'); r.escopo = texto(c.escopo, '', { vazio: true }); }
  } else {
    r.motor = um(c.motor, ['postgres', 'mysql', 'sqlserver', 'oracle'], 'o tipo de banco'); r.porta = porta(r.motor); r.banco = texto(c.banco, 'o nome do banco'); r.tls = c.tls !== false;
    /* Com IP, o driver do MySQL confere o certificado contra "localhost", e não contra o servidor. */
    if (r.motor === 'mysql' && r.tls && isIP(r.servidor)) throw new Erro('No MySQL com TLS, informe o nome do servidor, não o IP: é o nome que confere o certificado');
    const q = String(c.consulta || '').trim().replace(/;\s*$/, '');
    if (!/^(select|with)\b/i.test(q) || q.length > 20000 || q.includes(';') || q.includes('\0')) throw new Erro('A consulta precisa ser um único SELECT, sem ponto e vírgula no meio'); r.consulta = q;
    r.marca = texto(c.marca, '', { vazio: true }); r.inicio = texto(c.inicio, '', { vazio: true }); if (ULTIMO.test(q) && (!r.marca || !r.inicio)) throw new Erro('Quem usa :ultimo precisa informar a coluna de controle e o valor inicial'); if (r.inicio) lerMarca(r.inicio);
  }
  return r;
}
function validarCodigo(c) {
  const codigo = String(c.codigo || '').replaceAll('\r\n', '\n'), parametros = {}; if (!codigo.trim()) throw new Erro('Escreva o código do feed'); if (codigo.length > TETO.codigo) throw new Erro('O código passa de 100 mil caracteres');
  for (const [k, v] of Object.entries(c.parametros || {})) { if (!/^[A-Za-z_]\w{0,59}$/.test(k)) throw new Erro(`Nome de parâmetro inválido: ${k}`); parametros[k] = String(v ?? '').slice(0, 2000); } return { codigo, hosts: lerHosts(c.hosts), parametros };
}
const ULTIMO = /(?<![:\w]):ultimo\b/;
/* Trocar o destino e manter a senha guardada entregaria a senha a outro servidor. */
export const mesmoDestino = (a, b) => ['servidor', 'porta', 'usuario', 'protocolo', 'seguranca', 'motor', 'tls', 'entrada', 'urlToken', 'cliente', 'impressao'].every(k => (a?.[k] ?? null) === (b?.[k] ?? null) || (k === 'impressao' && !a?.[k])) && String(a?.hosts ?? '') === String(b?.hosts ?? '');
export const cifrarSegredo = s => guardar(String(s).replaceAll('\r\n', '\n').trimEnd());

/* ---------- comum ---------- */
export function curinga(p) { return new RegExp(`^${p.replace(/\*+/g, '*').replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.')}$`, 'is'); }
/* Planilhas exportadas no Windows costumam vir em Windows-1252. */
export function decodificar(b) { if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b); try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1252').decode(b); } }
/* Falhou: tenta de novo nas próximas rodadas, até o limite. Devolve se dá para seguir em frente. */
function resolve(e, chave, falhas) { const t = e.tentativas ||= {}; if (!falhas) { delete t[chave]; return true; } t[chave] = (t[chave] || 0) + 1; if (t[chave] < LIMITES.tentativas) return false; delete t[chave]; return true; }
const resumo = b => createHash('sha256').update(b).digest('hex');
const FALHA = { ECONNREFUSED: 'recusou a conexão. Confira a porta', ETIMEDOUT: 'não respondeu a tempo', ENOTFOUND: 'nome não encontrado', EAI_AGAIN: 'nome não encontrado', EHOSTUNREACH: 'sem rota até o servidor', ENETUNREACH: 'sem rota até o servidor', ECONNRESET: 'fechou a conexão' };
const explica = (e, quem) => (e instanceof Erro ? e : new Erro(`${quem}: ${FALHA[e.code] ? `${FALHA[e.code]} (${e.code})` : [e.message, e.code, e.responseText].filter(Boolean).join(' ').slice(0, 300) || 'falha na conexão'}`, 502));

/* ---------- arquivos ---------- */
const junta = (p, n) => `${p.replace(/\/+$/, '') || (p.startsWith('/') ? '' : '.')}/${n}`;
async function abrirSftp(c, segredo) {
  const { default: ssh } = await import('ssh2'), k = new ssh.Client(); let vista;
  await new Promise((ok, no) => {
    k.once('ready', ok).on('error', no).once('close', () => no(new Error('conexão encerrada'))); k.on('keyboard-interactive', (n, i, l, ps, fim) => fim(ps.map(() => segredo)));
    k.connect({ host: c.servidor, port: c.porta, username: c.usuario, readyTimeout: 15000, keepaliveInterval: 15000, ...(/^-----BEGIN/.test(segredo) ? { privateKey: segredo } : { password: segredo, tryKeyboard: true }), hostVerifier: x => { vista = `SHA256:${createHash('sha256').update(x).digest('base64').replace(/=+$/, '')}`; return vista === c.impressao; } });
  }).catch(e => { k.end(); k.on('error', () => {}); if (vista && vista !== c.impressao) throw new Erro(c.impressao ? `O servidor mudou de identidade e a senha não foi enviada. Ele apresentou ${vista}. Confirme com quem cuida dele antes de aceitar.` : `Confirme com quem cuida do servidor se a impressão digital dele é ${vista} e informe no feed. A senha ainda não foi enviada.`, 502); throw e; });
  const s = await new Promise((ok, no) => k.sftp((e, x) => (e ? no(e) : ok(x)))), p = (m, ...a) => new Promise((ok, no) => s[m](...a, (e, x) => (e ? no(e) : ok(x)))), ass = a => `${a.size}:${a.mtime}`;
  return {
    listar: async () => (await p('readdir', c.pasta)).filter(x => x.attrs.isFile()).map(x => ({ nome: x.filename, tam: x.attrs.size, ass: ass(x.attrs), ordem: x.attrs.mtime })), assinatura: async a => ass(await p('stat', junta(c.pasta, a.nome))),
    baixar: async a => { const ps = []; let n = 0; for await (const b of s.createReadStream(junta(c.pasta, a.nome))) { n += b.length; if (n > LIMITES.arquivo) throw new Erro('passa de 20 MB'); ps.push(b); } return Buffer.concat(ps); },
    mover: (a, d) => p('rename', junta(c.pasta, a.nome), d), apagar: a => p('unlink', junta(c.pasta, a.nome)), fechar: () => { k.on('error', () => {}); k.end(); },
  };
}
async function abrirFtp(c, segredo) {
  const { Client } = await import('basic-ftp'), k = new Client(20000); const ass = x => `${x.size}:${x.rawModifiedAt || ''}`;
  try { await k.access({ host: c.servidor, port: c.porta, user: c.usuario, password: segredo, secure: { ftps: true, ftpsi: 'implicit', ftp: false }[c.protocolo], secureOptions: { servername: /^[\d.:]+$/.test(c.servidor) ? undefined : c.servidor, minVersion: 'TLSv1.2' } }); const raiz = await k.pwd(); if (c.pasta !== '.') await k.cd(c.pasta); c = { ...c, raiz }; } catch (e) { k.close(); throw e; }
  const lista = async () => (await k.list()).filter(x => x.isFile);
  return {
    listar: async () => (await lista()).map(x => ({ nome: x.name, tam: x.size, ass: ass(x), ordem: x.modifiedAt?.getTime() || 0 })), assinatura: async a => { const x = (await lista()).find(y => y.name === a.nome); return x && ass(x); },
    baixar: async a => { const ps = []; let n = 0; await k.downloadTo(new Writable({ write(b, e, ok) { n += b.length; if (n > LIMITES.arquivo) return ok(new Erro('passa de 20 MB')); ps.push(Buffer.from(b)); ok(); } }), a.nome); return Buffer.concat(ps); },
    mover: (a, d) => k.rename(a.nome, d.startsWith('/') ? d : junta(c.raiz, d)), apagar: a => k.remove(a.nome), fechar: () => k.close(),
  };
}
const ident = a => resumo(`${a.nome}|${a.ass}`).slice(0, 16);
async function* arquivos(f, segredo, e, { teste }) {
  const c = f.conexao, nome = curinga(c.padrao), k = await (c.protocolo === 'sftp' ? abrirSftp : abrirFtp)(c, segredo);
  try {
    const l = (await k.listar()).filter(a => nome.test(a.nome) && !/[/\\\0\r\n]/.test(a.nome) && !['.', '..'].includes(a.nome)).sort((a, b) => a.ordem - b.ordem || (a.nome < b.nome ? -1 : 1)), lidos = e.lidos ||= {}; for (const n of Object.keys(lidos)) if (!l.some(a => a.nome === n)) delete lidos[n];
    const ids = new Set(l.map(a => ident(a))); for (const n of Object.keys(e.tentativas || {})) if (!ids.has(n)) delete e.tentativas[n];
    const novos = l.filter(a => lidos[a.nome] !== a.ass); let n = 0;
    for (const a of novos) {
      if (n++ >= (teste ? 1 : LIMITES.arquivos)) { yield { mais: true }; return; }
      const id = ident(a); let itens, erro;
      try { if (a.tam > LIMITES.arquivo) throw new Erro('passa de 20 MB'); const b = await k.baixar(a); if (await k.assinatura(a) !== a.ass || b.length !== a.tam) { yield { aviso: `${a.nome}: ainda está sendo enviado, fica para a próxima` }; continue; } itens = interpretar(decodificar(b), f.formato || 'csv', f.raiz).map(x => (x && typeof x === 'object' && !Array.isArray(x) ? { ...x, _arquivo: a.nome } : x)); }
      catch (x) { if (!(x instanceof Erro)) throw x; erro = `${a.nome}: ${x.message}`; }
      yield { itens, erro, origem: a.nome, feito: async falhas => {
        if (!resolve(e, id, falhas)) return false; const ok = !falhas;
        /* Arquivo que nunca deu certo fica onde está, para alguém olhar. */
        if (!ok || c.depois === 'manter') { lidos[a.nome] = a.ass; return !ok; }
        if (c.depois === 'apagar') { await k.apagar(a); return false; } await k.mover(a, junta(c.destino, a.nome)).catch(() => k.mover(a, junta(c.destino, `${Date.now()}-${a.nome}`)));
      } };
    }
  } finally { k.fechar(); }
}

/* ---------- e-mail ---------- */
async function tokenOauth(c, segredo) {
  let r; try { r = await fetch(c.urlToken, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: c.cliente, client_secret: segredo, ...(c.escopo ? { scope: c.escopo } : {}) }) }); } catch { throw new Erro('O servidor de token não respondeu', 502); }
  const t = r.ok && (await r.json().catch(() => ({}))).access_token; if (!t) throw new Erro(`O servidor de token recusou o pedido (${r.status})`, 502); return t;
}
export async function lerMensagem(bruto) {
  const { simpleParser } = await import('mailparser'), op = { skipImageLinks: true, skipTextToHtml: true, maxHtmlLengthToParse: 2e6 }, m = await simpleParser(bruto, op), end = x => [].concat(x || []).flatMap(y => y.value || []).flatMap(y => y.group || [y]).map(y => y.address?.toLowerCase()).filter(Boolean), de = m.from?.value?.[0];
  /* Só HTML junto com anexo: o leitor não gera o texto sozinho, então o HTML passa por ele de novo como mensagem simples. */
  const corpo = m.text?.trim() || (m.html ? (await simpleParser(Buffer.from(`Content-Type: text/html; charset=utf-8\r\n\r\n${m.html}`), op)).text : '') || '';
  return { item: { id: m.messageId || `sha256:${resumo(bruto)}`, de: de?.address?.toLowerCase() || '', de_nome: de?.name || '', para: end(m.to).join(', '), cc: end(m.cc).join(', '), assunto: m.subject || '', data: m.date && !Number.isNaN(+m.date) ? m.date.toISOString() : null, texto: corpo.trim().slice(0, 100000), anexos: m.attachments.map(a => a.filename || 'sem nome').join(', '), autenticacao: [].concat(m.headers.get('authentication-results') || []).map(x => (typeof x === 'string' ? x : x.value || '')).join('\n') }, anexos: m.attachments };
}
async function* mensagens(f, segredo, e, { teste }) {
  const { ImapFlow } = await import('imapflow'), c = f.conexao, k = new ImapFlow({ host: c.servidor, port: c.porta, secure: c.seguranca === 'imaps', ...(c.seguranca === 'imaps' ? {} : { doSTARTTLS: c.seguranca === 'starttls' }), auth: { user: c.usuario, ...(c.entrada === 'oauth' ? { accessToken: await tokenOauth(c, segredo) } : { pass: segredo }) }, tls: { minVersion: 'TLSv1.2' }, logger: false, disableAutoIdle: true, connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 60000 });
  let caiu; k.on('error', x => { caiu = x; });
  try {
    await k.connect(); const trava = await k.getMailboxLock(c.pasta, { readOnly: !!teste || c.depois === 'manter' });
    try {
      /* Se o servidor renumerou a caixa, os números antigos não valem mais: lê de novo e a chave evita repetição. */
      const val = String(k.mailbox.uidValidity); if (e.validade !== val) { for (const x of Object.keys(e)) delete e[x]; Object.assign(e, { validade: val, uid: 0 }); }
      const acha = async q => (await k.search({ ...q, ...(c.desde ? { since: new Date(`${c.desde}T00:00:00Z`) } : {}) }, { uid: true })) || [], pend = Object.keys(e.tentativas || {}).map(Number);
      const novas = (await acha({ uid: `${e.uid + 1}:*` })).filter(u => u > e.uid), velhas = pend.length ? await acha({ uid: pend.join(',') }) : []; for (const u of pend) if (!velhas.includes(u)) delete e.tentativas[u];
      const nome = c.le === 'anexos' && curinga(c.padrao); let n = 0;
      for (const uid of [...new Set([...velhas, ...novas])].sort((a, b) => a - b)) {
        if (n++ >= (teste ? 3 : LIMITES.mensagens)) { yield { mais: true }; return; }
        const m = await k.fetchOne(String(uid), { size: true }, { uid: true }); if (!m) { e.uid = Math.max(e.uid, uid); continue; }
        let itens = [], erro, ignorados = 0;
        try {
          if (m.size > LIMITES.mensagem) throw new Erro('passa de 25 MB'); const x = await k.fetchOne(String(uid), { source: true }, { uid: true }); if (!x?.source) throw new Error('mensagem sem conteúdo'); const { item, anexos } = await lerMensagem(x.source);
          if (c.remetentes.length && !c.remetentes.some(r => (r.startsWith('@') ? item.de.endsWith(r) : item.de === r))) ignorados = 1;
          else if (!nome) itens = [item]; else for (const a of anexos.filter(y => nome.test(y.filename || ''))) { if (a.content.length > LIMITES.arquivo) throw new Erro(`${a.filename} passa de 20 MB`); itens.push(...interpretar(decodificar(a.content), f.formato || 'csv', f.raiz).map(y => (y && typeof y === 'object' && !Array.isArray(y) ? { ...y, _arquivo: a.filename, _de: item.de, _mensagem: item.id } : y))); }
        } catch (x) { if (!(x instanceof Erro)) throw x; erro = `mensagem ${uid}: ${x.message}`; }
        yield { itens, erro, ignorados, origem: `mensagem ${uid}`, feito: async falhas => {
          e.uid = Math.max(e.uid, uid); if (!resolve(e, uid, falhas)) return false; if (falhas || ignorados) return falhas > 0;
          if (c.depois === 'lida') await k.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true }); if (c.depois === 'mover' && !await k.messageMove(String(uid), c.destino, { uid: true })) throw new Erro(`Não consegui mover para ${c.destino}`);
        } };
      }
    } finally { trava.release(); }
  } catch (x) { throw caiu || x; } finally { await Promise.race([k.logout().catch(() => {}), new Promise(r => setTimeout(r, 3000))]); k.close(); }
}

/* ---------- banco ---------- */
/* A coluna de controle precisa ser número ou data: texto tem ordem diferente em cada banco. */
export function lerMarca(v) {
  if (v instanceof Date && !Number.isNaN(+v)) return { t: 'data', v: v.toISOString() }; if (typeof v === 'bigint' || typeof v === 'number') return { t: 'num', v: String(v) };
  if (/^-?\d{1,30}(\.\d{1,20})?$/.test(v)) return { t: 'num', v: String(v) }; if (/^\d{4}-\d\d-\d\d([T ][\d:.]+(Z|[+-]\d\d:?\d\d)?)?$/.test(v) && !Number.isNaN(Date.parse(v))) return { t: 'data', v: new Date(v).toISOString() };
  throw new Erro('A coluna de controle precisa ser número ou data');
}
const menor = (a, b) => (a.t !== b.t ? true : a.t === 'data' ? a.v < b.v : /\./.test(a.v + b.v) ? Number(a.v) < Number(b.v) : BigInt(a.v) < BigInt(b.v));
/* Volta 10 ms: os bancos guardam frações que a data do JavaScript não tem. Reler é inofensivo, a chave evita repetição. */
const parametro = m => (m.t === 'data' ? new Date(Date.parse(m.v) - 10) : /\./.test(m.v) || Math.abs(Number(m.v)) <= Number.MAX_SAFE_INTEGER ? Number(m.v) : m.v);
const limpo = v => (v instanceof Date ? (Number.isNaN(+v) ? null : v.toISOString()) : typeof v === 'bigint' ? String(v) : Buffer.isBuffer(v) || v instanceof Uint8Array ? `[${v.length} bytes]` : v);
const nomeTls = h => (/^[\d.]+$|:/.test(h) ? undefined : h);
/* Todos abrem transação e nunca confirmam. PostgreSQL, MySQL e Oracle ainda recusam escrita na própria transação; o SQL Server não tem isso. */
const MOTORES = {
  async postgres(c, senha, sql, v, max) {
    const { default: pg } = await import('pg'), k = new pg.Client({ host: c.servidor, port: c.porta, user: c.usuario, password: senha, database: c.banco, connectionTimeoutMillis: 15000, statement_timeout: LIMITES.consultaMs, query_timeout: LIMITES.consultaMs + 5000, application_name: 'panthera-secops', ssl: c.tls ? { minVersion: 'TLSv1.2', servername: nomeTls(c.servidor) } : false }); k.on('error', () => {});
    try { await k.connect(); await k.query('BEGIN READ ONLY'); await k.query({ text: `DECLARE leitura NO SCROLL CURSOR FOR ${sql.replace(new RegExp(ULTIMO, 'g'), '$1')}`, values: v === undefined ? [] : [v], queryMode: 'extended' }); return (await k.query(`FETCH ${max} FROM leitura`)).rows; } finally { await k.end().catch(() => {}); }
  },
  async mysql(c, senha, sql, v, max) {
    const { default: my } = await import('mysql2'), n = sql.match(new RegExp(ULTIMO, 'g'))?.length || 0, k = my.createConnection({ host: c.servidor, port: c.porta, user: c.usuario, password: senha, database: c.banco, connectTimeout: 15000, timezone: 'Z', supportBigNumbers: true, multipleStatements: false, ssl: c.tls ? { minVersion: 'TLSv1.2', verifyIdentity: true } : undefined }); let caiu; k.on('error', e => { caiu = e; });
    const alarme = setTimeout(() => k.destroy(), LIMITES.consultaMs + 15000), q = s => new Promise((ok, no) => k.query(s, e => (e ? no(e) : ok())));
    try { await q('START TRANSACTION READ ONLY'); const r = []; for await (const l of k.query({ sql: sql.replace(new RegExp(ULTIMO, 'g'), '?'), values: Array(n).fill(v) }).stream()) if (r.push({ ...l }) >= max) break; return r; } catch (e) { throw caiu || e; } finally { clearTimeout(alarme); k.destroy(); }
  },
  async sqlserver(c, senha, sql, v, max) {
    const { Connection, Request, TYPES } = await import('tedious').then(m => m.default || m), k = new Connection({ server: c.servidor, authentication: { type: 'default', options: { userName: c.usuario, password: senha } }, options: { database: c.banco, port: c.porta, encrypt: c.tls, trustServerCertificate: false, connectTimeout: 15000, requestTimeout: LIMITES.consultaMs, useUTC: true, appName: 'panthera-secops' } }); k.on('error', () => {});
    try {
      await new Promise((ok, no) => k.connect(e => (e ? no(e) : ok()))); await new Promise((ok, no) => k.beginTransaction(e => (e ? no(e) : ok()))); const r = []; let bastou = false;
      await new Promise((ok, no) => { const p = new Request(sql.replace(new RegExp(ULTIMO, 'g'), '@ultimo'), e => (e && !bastou ? no(e) : ok())); if (v !== undefined) p.addParameter('ultimo', v instanceof Date ? TYPES.DateTime2 : Number.isInteger(v) || typeof v === 'string' ? TYPES.BigInt : TYPES.Float, v); p.on('row', cs => { if (r.length < max) r.push(Object.fromEntries(cs.map(x => [x.metadata.colName, x.value]))); else if (!bastou) { bastou = true; k.cancel(); } }); k.execSql(p); });
      await new Promise(ok => k.rollbackTransaction(() => ok())); return r;
    } finally { k.close(); }
  },
  async oracle(c, senha, sql, v, max) {
    const o = await import('oracledb').then(m => m.default || m), k = await o.getConnection({ user: c.usuario, password: senha, connectString: `${c.tls ? 'tcps' : 'tcp'}://${c.servidor}:${c.porta}/${c.banco}?connect_timeout=15` });
    try { k.callTimeout = LIMITES.consultaMs; await k.execute('SET TRANSACTION READ ONLY'); const { rows } = await k.execute(sql, v === undefined ? {} : { ultimo: v }, { outFormat: o.OUT_FORMAT_OBJECT, maxRows: max, fetchTypeHandler: m => ([o.DB_TYPE_CLOB, o.DB_TYPE_NCLOB].includes(m.dbType) ? { type: o.STRING } : m.dbType === o.DB_TYPE_NUMBER && m.precision > 15 ? { type: o.STRING } : undefined) }); return rows.map(l => Object.fromEntries(Object.entries(l).map(([a, b]) => [a === a.toUpperCase() ? a.toLowerCase() : a, b]))); } finally { await k.rollback().catch(() => {}); await k.close().catch(() => {}); }
  },
};
async function* linhas(f, segredo, e, { teste }) {
  const c = f.conexao, usa = ULTIMO.test(c.consulta), de = usa ? e.marca || lerMarca(c.inicio) : null, max = teste ? 3 : LIMITES.linhas, ls = await MOTORES[c.motor](c, segredo, c.consulta, usa ? parametro(de) : undefined, max + 1), cheia = ls.length > max; if (cheia) ls.length = max;
  if (cheia && !usa && !teste) throw new Erro(`A consulta traz mais de ${LIMITES.linhas.toLocaleString('pt-BR')} linhas. Use :ultimo e a coluna de controle para ler aos poucos.`);
  let fim = de; if (usa) for (const l of ls) { const k = Object.keys(l).find(x => x.toLowerCase() === c.marca.toLowerCase()); if (!k) throw new Erro(`A consulta não devolve a coluna ${c.marca}`); const m = lerMarca(l[k]); if (fim !== de && menor(m, fim)) throw new Erro(`A consulta precisa vir em ordem crescente de ${c.marca}`); if (m.t !== de.t) throw new Erro('O valor inicial e a coluna de controle são de tipos diferentes'); fim = m; }
  if (cheia && usa && !menor(de, fim)) throw new Erro(`Há linhas demais com o mesmo valor em ${c.marca}. Use uma coluna que varie mais.`);
  let falhas = 0; for (let i = 0; i < ls.length; i += 500) yield { itens: ls.slice(i, i + 500).map(l => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, limpo(v)]))), origem: 'consulta', feito: async n => { falhas += n; if (i + 500 < ls.length || !resolve(e, 'consulta', falhas)) return false; if (usa) e.marca = fim; return falhas > 0; } };
  if (cheia && !falhas) yield { mais: true };
}

/* ---------- JavaScript ---------- */
async function* codigo(f, segredo, e, { teste }) {
  const c = f.conexao, antes = JSON.stringify(e.guardado ?? {}); let r;
  try { r = await rodarCodigo({ ...c, segredo, estado: e.guardado ?? {} }); } catch (x) { if (x.logs?.length) x.message += `\n${x.logs.map(l => `registro: ${l}`).join('\n')}`; throw x; } if (r.logs.length) yield { registro: r.logs };
  if (r.itens.length > LIMITES.linhas) throw new Erro(`O código devolveu mais de ${LIMITES.linhas.toLocaleString('pt-BR')} itens. Devolva em partes, com { itens, mais: true }.`); if (r.mais && !teste && JSON.stringify(r.estado) === antes) throw new Erro('O código pediu para continuar, mas não mudou o estado: leria a mesma coisa para sempre');
  /* O estado só anda depois que tudo foi gravado. */
  let falhas = 0; for (let i = 0; i < Math.max(1, r.itens.length); i += 500) yield { itens: r.itens.slice(i, i + 500), origem: 'código', feito: async n => { falhas += n; if (i + 500 < r.itens.length || !resolve(e, 'código', falhas)) return false; e.guardado = r.estado; return falhas > 0; } };
  if (r.mais && !falhas) yield { mais: true };
}

const LEITORES = { js: [codigo, 'Código'], ftp: [arquivos, 'Servidor de arquivos'], email: [mensagens, 'Caixa de e-mail'], banco: [linhas, 'Banco'] };
export async function* conectar(f, estado, o = {}) {
  const [ler, quem] = LEITORES[f.tipo]; if (!f.segredo && f.tipo !== 'js') throw new Erro('Informe a senha deste feed'); let s; try { s = f.segredo && abrir(f.segredo); } catch (e) { throw e.codigo ? e : new Erro('A senha guardada não abre com a CHAVE_SEGREDOS atual. Digite a senha de novo.'); }
  try { yield* ler({ ...f, conexao: validar(f) }, s, estado, o); } catch (e) { throw explica(e, quem); }
}
