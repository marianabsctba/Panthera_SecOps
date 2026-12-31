/* Entrada: senha com scrypt, segundo fator TOTP, login único (OpenID Connect e SAML), diretório LDAP e tokens de API. */
import { createHash, createHmac, createPublicKey, randomBytes, scrypt, timingSafeEqual, verify, createCipheriv, createDecipheriv } from 'node:crypto';
import { promisify } from 'node:util';
import { Erro } from '../motor/base.js';
import { Saml } from './saml.js';
import { Diretorio } from './ldap.js';
import { Scim } from './scim.js';
import { encode } from 'uqr';

const derivar = promisify(scrypt), CUSTO = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const resumo = t => createHash('sha256').update(t).digest('hex');
export const aleatorio = (n = 32) => randomBytes(n).toString('base64url');
export async function cifrar(senha) { const s = randomBytes(16); return `${s.toString('hex')}:${(await derivar(senha, s, 32, CUSTO)).toString('hex')}`; }
async function confere(senha, g) { const [s, h] = g.split(':'); return timingSafeEqual(await derivar(senha, Buffer.from(s, 'hex'), 32, CUSTO), Buffer.from(h, 'hex')); }
const FALSA = cifrar('ninguem usa esta senha');
export const parametros = p => p.objeto('parametros', 'seguranca');
export function exigirSenha(p, s) { const { minimoSenha } = parametros(p); if (typeof s !== 'string' || s.length < minimoSenha || s.length > 200) throw new Erro(`A senha precisa ter ao menos ${minimoSenha} caracteres`); }

/* ---------- TOTP (RFC 6238) ---------- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const para32 = b => { let s = '', v = 0, n = 0; for (const x of b) { v = (v << 8) | x; n += 8; while (n >= 5) { s += B32[(v >>> (n - 5)) & 31]; n -= 5; } v &= 255; } return n ? s + B32[(v << (5 - n)) & 31] : s; };
const de32 = s => { const o = []; let v = 0, n = 0; for (const c of s) { v = (v << 5) | B32.indexOf(c); n += 5; if (n >= 8) { o.push((v >>> (n - 8)) & 255); n -= 8; } v &= 4095; } return Buffer.from(o); };
export function codigoTotp(seg, passo) { const c = Buffer.alloc(8); c.writeBigUInt64BE(BigInt(passo)); const h = createHmac('sha1', de32(seg)).update(c).digest(), i = h[19] & 15; return String((h.readUInt32BE(i) & 0x7fffffff) % 1e6).padStart(6, '0'); }
/* O segredo do segundo fator fica cifrado com a chave da instalação, fora do banco. */
const chave = () => { const k = process.env.CHAVE_SEGREDOS; if (!k || k.length < 32) throw new Erro('Guardar segredos exige a variável CHAVE_SEGREDOS com 32 caracteres ou mais. Peça à administração.', 503); return createHash('sha256').update(k).digest(); };
export const guardar = s => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', chave(), iv), d = Buffer.concat([c.update(s), c.final()]); return Buffer.concat([iv, c.getAuthTag(), d]).toString('base64'); };
export const abrir = g => { const b = Buffer.from(g, 'base64'), d = createDecipheriv('aes-256-gcm', chave(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return d.update(b.subarray(28)).toString() + d.final('utf8'); };
const passoValido = (seg, cod) => { const agora = Math.floor(Date.now() / 30000); return [agora, agora - 1, agora + 1].find(x => /^\d{6}$/.test(cod) && timingSafeEqual(Buffer.from(codigoTotp(seg, x)), Buffer.from(cod))); };

/* O QR Code é desenhado aqui: a chave não passa por nenhum serviço de fora. */
function qr(texto) { const { size, data } = encode(texto, { ecc: 'M', border: 4 }); return { lado: size, d: data.map((l, y) => l.map((x, i) => (x ? `M${i} ${y}h1v1h-1z` : '')).join('')).join('') }; }

export class Acesso {
  constructor(p, env = process.env) { this.p = p; this.b = p.banco; this.env = env; this.saml = Saml.configurado(env) ? new Saml(this.b, env) : null; this.ldap = Diretorio.configurado(env) ? new Diretorio(env) : null; this.scim = Scim.configurado(env) ? new Scim(p, this, env) : null; }
  aud(id, acao, alvo = '', det = '') { return this.p.trabalhar({ ...this.p.constructor.SISTEMA, id }, w => w.auditar(acao, alvo, det)); }
  async criarUsuario({ login, nome, email, senha, externo = null, grupos = [], trocar = false }, t = this.b) {
    if (!/^[\p{L}\p{N}._@-]{2,80}$/u.test(login || '') || !nome?.trim()) throw new Erro('Informe nome e um login com letras, números, ponto, @, _ ou -');
    if (email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) throw new Erro('E-mail inválido');
    if (await t.um('SELECT 1 FROM usuarios WHERE lower(login)=lower($1)', [login])) throw new Erro('Este login já existe');
    const { id } = await t.um('INSERT INTO usuarios(login,nome,email,senha,externo,grupos,trocar) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id', [login, nome.trim(), email || null, senha ? await cifrar(senha) : null, externo, grupos, trocar]);
    await this.p.mudou(t, 'pessoas'); return id;
  }
  async sessao(id, pendente = false) { const token = aleatorio(); await this.b.q('INSERT INTO sessoes(token,usuario,criada,vista,pendente) VALUES($1,$2,now(),now(),$3)', [resumo(token), id, pendente]); return token; }
  async entrar(login, senha) {
    let u = await this.b.um('SELECT * FROM usuarios WHERE lower(login)=lower($1)', [String(login || '').slice(0, 100)]); const par = parametros(this.p);
    if (u?.bloqueado_ate && Date.parse(u.bloqueado_ate) > Date.now()) throw new Erro('Conta bloqueada por excesso de tentativas. Tente mais tarde.', 429);
    /* Faz a mesma conta quando o login não existe, para o tempo de resposta não entregar isso. */
    let certa = await confere(String(senha || '').slice(0, 200), u?.senha || await FALSA);
    /* Conta com senha local não vai ao diretório: ninguém assume o login dela criando um igual na rede. */
    let rede = false;
    if (this.ldap && (!u || u.externo?.startsWith('ldap|') || (u.scim === 'ativo' && !u.senha))) { const x = (!u || u.ativo) && await this.ldap.conferir(login, senha); certa = false; if (x) { u = await this.externo(x); rede = certa = true; if (u.bloqueado_ate && Date.parse(u.bloqueado_ate) > Date.now()) throw new Erro('Conta bloqueada por excesso de tentativas. Tente mais tarde.', 429); } }
    if (!u?.ativo || !(u.senha || rede) || !certa) { if (u) await this.errou(u.id, par); await this.aud(u?.id ?? null, 'falha de entrada', String(login).slice(0, 80)); throw new Erro('Login ou senha incorretos', 401); }
    if (u.totp) return { token: await this.sessao(u.id, true), segundo: true };
    await this.b.q('UPDATE usuarios SET falhas=0, bloqueado_ate=NULL, ultimo=now() WHERE id=$1', [u.id]);
    await this.aud(u.id, 'entrada', u.login);
    return { token: await this.sessao(u.id), id: u.id, trocar: u.trocar };
  }
  /* A soma é feita no banco: tentativas em paralelo, em nós diferentes, contam todas. */
  errou(id, par) { return this.b.q(`UPDATE usuarios SET falhas=CASE WHEN falhas+1>=$2 THEN 0 ELSE falhas+1 END, bloqueado_ate=CASE WHEN falhas+1>=$2 THEN now()+($3||' minutes')::interval ELSE bloqueado_ate END WHERE id=$1`, [id, par.tentativas, String(par.bloqueioMin)]); }
  async segundo(token, cod) {
    const s = await this.b.um("SELECT s.token,u.* FROM sessoes s JOIN usuarios u ON u.id=s.usuario WHERE s.token=$1 AND s.pendente AND s.criada>now()-interval '5 minutes'", [resumo(token || '')]);
    if (!s?.ativo) throw new Erro('Entre de novo com login e senha', 401);
    if (s.bloqueado_ate && Date.parse(s.bloqueado_ate) > Date.now()) throw new Erro('Conta bloqueada por excesso de tentativas. Tente mais tarde.', 429);
    cod = String(cod || '').replace(/\s/g, '');
    const passo = passoValido(abrir(s.totp), cod); let ok = false;
    /* Cada código vale uma vez só, mesmo com dois pedidos ao mesmo tempo. */
    if (passo !== undefined) ok = !!await this.b.um('UPDATE usuarios SET totp_passo=$2 WHERE id=$1 AND coalesce(totp_passo,0)<$2 RETURNING id', [s.id, passo]);
    else if (cod.length > 8) ok = !!await this.b.um('UPDATE usuarios SET recuperacao=array_remove(recuperacao,$2) WHERE id=$1 AND $2=ANY(recuperacao) RETURNING id', [s.id, resumo(cod)]);
    if (!ok) { await this.errou(s.id, parametros(this.p)); await this.aud(s.id, 'falha no segundo fator', s.login); throw new Erro('Código incorreto', 401); }
    await this.b.q('DELETE FROM sessoes WHERE token=$1', [s.token]);
    await this.b.q('UPDATE usuarios SET falhas=0, bloqueado_ate=NULL, ultimo=now() WHERE id=$1', [s.id]); await this.aud(s.id, 'entrada com segundo fator', s.login);
    return { token: await this.sessao(s.id), id: s.id, trocar: s.trocar };
  }
  async quem(token, tocar = true) {
    if (!token) return null;
    const par = parametros(this.p), s = await this.b.um(`SELECT s.usuario,u.trocar,(u.totp IS NOT NULL) mfa,(u.senha IS NOT NULL OR u.externo LIKE 'ldap|%') local, now()-s.vista > interval '30 seconds' velha FROM sessoes s JOIN usuarios u ON u.id=s.usuario WHERE s.token=$1 AND NOT s.pendente AND u.ativo AND s.vista>now()-($2||' minutes')::interval AND s.criada>now()-($3||' hours')::interval`, [resumo(token), String(par.sessaoMin), String(par.sessaoMaxHoras)]);
    if (s?.velha && tocar) await this.b.q('UPDATE sessoes SET vista=now() WHERE token=$1', [resumo(token)]);
    return s && { id: s.usuario, trocar: s.trocar, mfa: s.mfa, exigeMfa: !!par.exigirMfa && s.local && !s.mfa };
  }
  async porToken(t) { const x = await this.b.um('UPDATE tokens k SET usado=now() FROM usuarios u WHERE k.resumo=$1 AND k.vence>now() AND u.id=k.usuario AND u.ativo RETURNING k.usuario', [resumo(t)]); return x && { id: x.usuario }; }
  sair(token) { return this.b.q('DELETE FROM sessoes WHERE token=$1', [resumo(token || '')]); }
  async trocarSenha(id, atual, nova) {
    const u = await this.b.um('SELECT * FROM usuarios WHERE id=$1', [id]);
    if (!u.senha) throw new Erro('Sua senha é a da organização. Troque por lá.');
    if (!await confere(String(atual || ''), u.senha)) throw new Erro('A senha atual não confere');
    exigirSenha(this.p, nova); if (nova === atual) throw new Erro('Escolha uma senha diferente da atual');
    await this.b.q('UPDATE usuarios SET senha=$2, trocar=false WHERE id=$1', [id, await cifrar(nova)]); await this.b.q('DELETE FROM sessoes WHERE usuario=$1', [id]); await this.aud(id, 'troca de senha', u.login);
  }
  async iniciarMfa(id, login) { const s = para32(randomBytes(20)), endereco = `otpauth://totp/${encodeURIComponent(`Panthera SecOps:${login}`)}?secret=${s}&issuer=Panthera%20SecOps`; return { segredo: s, qr: qr(endereco), pacote: guardar(JSON.stringify({ id, s, ate: Date.now() + 6e5 })), endereco }; }
  async confirmarMfa(id, pacote, cod) {
    let d; try { d = JSON.parse(abrir(pacote)); } catch (e) { if (e.codigo) throw e; throw new Erro('Comece de novo'); }
    if (d.id !== id || d.ate < Date.now()) throw new Erro('O tempo acabou. Comece de novo.');
    const passo = passoValido(d.s, String(cod || '').replace(/\s/g, '')); if (passo === undefined) throw new Erro('Código incorreto. Confira a hora do aparelho.');
    const rec = Array.from({ length: 8 }, () => aleatorio(9));
    await this.b.q('UPDATE usuarios SET totp=$2, totp_passo=$3, recuperacao=$4 WHERE id=$1', [id, guardar(d.s), passo, rec.map(resumo)]); await this.aud(id, 'ativou o segundo fator'); return { recuperacao: rec };
  }

  /* ---------- pessoa que vem de fora ---------- */
  /* Acha ou cria a conta. Só valem grupos que existem aqui; o de administradores nunca vem de fora. grupos nulo: o provedor não informou, mantém os atuais. */
  async externo({ ext, login, nome, email, grupos, origem, chaves = [] }) {
    const vem = new Set((grupos || []).map(x => String(x).trim().toLowerCase())), gs = this.p.listar('grupo').filter(g => g.id !== 'administradores' && [g.id, g.nome, ...(g.diretorio || [])].some(x => vem.has(String(x).toLowerCase()))).map(g => g.id), busca = () => this.b.um('SELECT * FROM usuarios WHERE externo=$1', [ext]);
    const semGrupo = async () => { await this.aud(null, 'login externo sem grupo', String(login).slice(0, 80)); throw new Erro('Sua conta ainda não tem acesso. Peça à administração um grupo no diretório.', 403); };
    let u = await busca(); login = String(login);
    /* Com SCIM, quem diz quem existe e em que grupo está é o provedor. O primeiro login só liga a conta que ele criou. */
    if (!u && this.scim) {
      const ks = chaves.map(String), l = await this.b.q("SELECT * FROM usuarios WHERE scim='ativo' AND (scim_dados->>'externalId'=ANY($1) OR lower(scim_dados->>'userName')=ANY($2)) LIMIT 2", [ks, ks.map(k => k.toLowerCase())]);
      const nega = async m => { await this.aud(null, 'login externo recusado', login.slice(0, 80), m); throw new Erro(m, 403); };
      if (l.length !== 1) await nega('Sua conta ainda não foi criada pela organização. Fale com a administração.');
      /* Mesmo provedor com outro identificador é outra pessoa usando um nome que já foi de alguém. */
      if (l[0].externo?.startsWith(origem) || (!l[0].externo && !await this.b.um('UPDATE usuarios SET externo=$2 WHERE id=$1 AND externo IS NULL RETURNING id', [l[0].id, ext]) && !await busca())) await nega('Esta conta está ligada a outro login. Fale com a administração.');
      u = await busca() || l[0];
    }
    if (u?.scim === 'ativo') { if (!u.ativo) throw new Erro('Conta desativada', 403); if (!u.grupos.length) await semGrupo(); return u; }
    if (!u) {
      if (!gs.length) await semGrupo();
      let l = login.replace(/[^\p{L}\p{N}._@-]/gu, '_').slice(0, 70); if (l.length < 2 || await this.b.um('SELECT 1 FROM usuarios WHERE lower(login)=lower($1)', [l])) l = `${l.slice(0, 60)}-${resumo(ext).slice(0, 8)}`;
      /* Dois primeiros acessos ao mesmo tempo: o segundo usa a conta que o primeiro criou. */
      try { await this.criarUsuario({ login: l, nome: String(nome).slice(0, 120), email: /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email || '') ? email : null, externo: ext, grupos: gs }); } catch (e) { if (!await busca()) throw e; }
      u = await busca();
    } else if (grupos) {
      const novos = [...gs, ...(u.grupos.includes('administradores') ? ['administradores'] : [])]; if (novos.sort().join() !== [...u.grupos].sort().join()) { await this.b.q('UPDATE usuarios SET grupos=$2 WHERE id=$1', [u.id, novos]); await this.p.mudou(this.b, 'pessoas'); u.grupos = novos; }
      if (!novos.length) await semGrupo();
    }
    if (!u.ativo) throw new Erro('Conta desativada', 403);
    return u;
  }
  async abrirExterno(u) { await this.b.q('UPDATE usuarios SET ultimo=now() WHERE id=$1', [u.id]); await this.aud(u.id, 'entrada por login único', u.login); return this.sessao(u.id); }

  /* ---------- SAML ---------- */
  exigirSaml() { if (!this.saml) throw new Erro('Login único não configurado', 404); return this.saml; }
  async irSaml() { const { url, pedido } = await this.exigirSaml().ir(); return { url, cookie: guardar(JSON.stringify({ pedido, ate: Date.now() + 6e5 })) }; }
  /* A resposta chega por POST de outro site, sem os cookies daqui. Ela vira um bilhete de um minuto e a entrada termina em um GET, que traz o cookie de quem começou. */
  async voltaSaml(resposta) { const x = await this.exigirSaml().conferir(resposta), b = aleatorio(); await this.b.q("INSERT INTO idas(id,dados,vence) VALUES($1,$2,now()+interval '1 minute')", [`bilhete:${resumo(b)}`, x]); return b; }
  async fimSaml(bilhete, cookie) {
    this.exigirSaml(); const x = (await this.b.um('DELETE FROM idas WHERE id=$1 AND vence>now() RETURNING dados', [`bilhete:${resumo(bilhete || '')}`]))?.dados; let st; try { st = JSON.parse(abrir(cookie)); } catch { /* recusado abaixo */ }
    /* Sem isto, alguém poderia fazer outra pessoa entrar na conta errada. */
    if (!x || !st || st.ate < Date.now() || st.pedido !== x.pedido) throw new Erro('O login não foi concluído neste navegador. Tente de novo.', 401);
    return this.abrirExterno(await this.externo(x));
  }

  /* ---------- OpenID Connect: código de autorização com PKCE ---------- */
  get oidc() { const e = this.env; return e.OIDC_EMISSOR && e.OIDC_CLIENTE && e.URL_PUBLICA ? { emissor: e.OIDC_EMISSOR.replace(/\/$/, ''), cliente: e.OIDC_CLIENTE, segredo: e.OIDC_SEGREDO, nome: e.OIDC_NOME || 'login único', grupos: e.OIDC_CAMPO_GRUPOS || 'groups', volta: `${e.URL_PUBLICA.replace(/\/$/, '')}/api/oidc/volta` } : null; }
  async descobrir() {
    if (this.meta?.ate > Date.now()) return this.meta;
    const o = this.oidc, m = await pega(`${o.emissor}/.well-known/openid-configuration`);
    if (m.issuer?.replace(/\/$/, '') !== o.emissor) throw new Erro('O emissor do login único não confere', 502);
    return this.meta = { ...m, chaves: (await pega(m.jwks_uri)).keys, ate: Date.now() + 36e5 };
  }
  async irOidc() {
    const o = this.oidc; if (!o) throw new Erro('Login único não configurado', 404);
    const m = await this.descobrir(), st = { estado: aleatorio(), nonce: aleatorio(), prova: aleatorio(48), ate: Date.now() + 6e5 }, u = new URL(m.authorization_endpoint);
    for (const [k, v] of Object.entries({ response_type: 'code', client_id: o.cliente, redirect_uri: o.volta, scope: 'openid profile email', state: st.estado, nonce: st.nonce, code_challenge: createHash('sha256').update(st.prova).digest('base64url'), code_challenge_method: 'S256' })) u.searchParams.set(k, v);
    return { url: u.href, cookie: guardar(JSON.stringify(st)) };
  }
  async voltaOidc(q, cookie) {
    const o = this.oidc; let st; try { st = JSON.parse(abrir(cookie)); } catch { throw new Erro('O login expirou. Tente de novo.', 401); }
    if (st.ate < Date.now() || !q.get('state') || q.get('state') !== st.estado || !q.get('code')) throw new Erro('O login não foi concluído. Tente de novo.', 401);
    const m = await this.descobrir(), r = await pega(m.token_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: o.volta, client_id: o.cliente, ...(o.segredo ? { client_secret: o.segredo } : {}), code_verifier: st.prova }) });
    const c = this.conferirToken(r.id_token, m, o, st.nonce), ext = `${o.emissor}|${c.sub}`;
    const u = await this.externo({ ext, origem: `${o.emissor}|`, chaves: [c[this.env.OIDC_CAMPO_ID || 'sub']].filter(x => typeof x === 'string' && x), login: c.preferred_username || c.email || c.sub, nome: c.name || c.email || c.sub, email: c.email_verified === false ? null : c.email, grupos: c[o.grupos] === undefined ? null : [].concat(c[o.grupos]) });
    return this.abrirExterno(u);
  }
  conferirToken(jwt, m, o, nonce) {
    const nao = x => { throw new Erro(`Login único recusado: ${x}`, 401); }, ps = String(jwt || '').split('.'); if (ps.length !== 3) nao('resposta sem identificação');
    let h, c; try { [h, c] = ps.slice(0, 2).map(x => JSON.parse(Buffer.from(x, 'base64url'))); } catch { nao('formato'); }
    /* Lista fechada de algoritmos: "none" e HMAC ficam de fora. */
    const alg = { RS256: { hash: 'sha256', kty: 'RSA' }, ES256: { hash: 'sha256', kty: 'EC', dsaEncoding: 'ieee-p1363' } }[h.alg] || nao('algoritmo'), k = m.chaves.find(x => x.kty === alg.kty && (!h.kid || x.kid === h.kid) && x.use !== 'enc') || nao('chave desconhecida');
    if (!verify(alg.hash, Buffer.from(`${ps[0]}.${ps[1]}`), { key: createPublicKey({ key: k, format: 'jwk' }), ...(alg.dsaEncoding ? { dsaEncoding: alg.dsaEncoding } : {}) }, Buffer.from(ps[2], 'base64url'))) nao('assinatura');
    const s = Date.now() / 1000, aud = [].concat(c.aud);
    if (c.iss?.replace(/\/$/, '') !== o.emissor) nao('emissor'); if (!aud.includes(o.cliente) || (aud.length > 1 && c.azp !== o.cliente)) nao('destino'); if (!(c.exp > s - 60)) nao('vencido'); if (c.iat > s + 300) nao('data'); if (c.nonce !== nonce) nao('nonce'); if (!c.sub) nao('sem identificador');
    return c;
  }
}
async function pega(url, o = {}) {
  if (!/^https:\/\//.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(url)) throw new Erro('O login único exige HTTPS', 502);
  let r; try { r = await fetch(url, { ...o, redirect: 'error', signal: AbortSignal.timeout(10000) }); } catch { throw new Erro('O login único não respondeu', 502); }
  if (!r.ok) throw new Erro('O login único recusou o pedido', 502); return r.json();
}
