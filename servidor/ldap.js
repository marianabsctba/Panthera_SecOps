/* Login pelo diretório da organização (Active Directory, OpenLDAP, FreeIPA). A senha é conferida lá e nunca é guardada aqui. */
import fs from 'node:fs';
import { Client } from 'ldapts';
import { Erro } from '../motor/base.js';
import { log } from './log.js';

/* RFC 4515: o que a pessoa digita não pode virar parte do filtro. */
export const escapar = s => String(s).replace(/[\\*()\0]/g, c => `\\${c.charCodeAt(0).toString(16).padStart(2, '0')}`);
const cn = dn => /^cn=((?:\\.|[^,\\+])+)/i.exec(dn)?.[1].replace(/\\([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\(.)/g, '$1');
const lista = v => (v === undefined || v === null ? [] : [].concat(v)), texto = v => lista(v).map(x => (Buffer.isBuffer(x) ? x.toString('utf8') : String(x))).find(Boolean) || null;

export class Diretorio {
  constructor(env) {
    const u = new URL(env.LDAP_URL), local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname); this.starttls = env.LDAP_STARTTLS === '1';
    if (!['ldap:', 'ldaps:'].includes(u.protocol)) throw new Error('LDAP_URL precisa começar com ldaps:// ou ldap://');
    if (u.protocol === 'ldap:' && !this.starttls && !local) throw new Error('LDAP sem criptografia expõe as senhas: use ldaps:// ou LDAP_STARTTLS=1');
    if (!env.LDAP_BASE) throw new Error('Defina LDAP_BASE');
    this.url = env.LDAP_URL; this.base = env.LDAP_BASE; this.conta = env.LDAP_USUARIO || ''; this.senha = env.LDAP_SENHA || ''; this.nome = env.LDAP_NOME || 'rede';
    if (this.conta && !this.senha) throw new Error('Defina LDAP_SENHA');
    this.filtro = env.LDAP_FILTRO || '(|(sAMAccountName={login})(userPrincipalName={login})(uid={login}))'; if (!this.filtro.includes('{login}')) throw new Error('LDAP_FILTRO precisa ter {login}');
    this.baseGrupos = env.LDAP_BASE_GRUPOS || ''; this.filtroGrupos = env.LDAP_FILTRO_GRUPOS || '(|(member={dn})(uniqueMember={dn}))';
    this.tls = { minVersion: 'TLSv1.2', servername: u.hostname, ...(env.LDAP_CA ? { ca: fs.readFileSync(env.LDAP_CA) } : {}) };
  }
  static configurado(env) { return !!env.LDAP_URL; }
  async ligar() { const c = new Client({ url: this.url, timeout: 8000, connectTimeout: 5000, ...(this.url.startsWith('ldaps') ? { tlsOptions: this.tls } : {}) }); try { if (this.starttls) await c.startTLS(this.tls); return c; } catch (e) { await c.unbind().catch(() => {}); throw e; } }
  /* Devolve a pessoa, ou null quando login ou senha não conferem. */
  async conferir(login, senha) {
    login = String(login || '').trim();
    /* Senha vazia vira acesso anônimo em muitos diretórios, e o servidor responde "ok". */
    if (!login || login.length > 100 || typeof senha !== 'string' || !senha) return null;
    let c, achados;
    try {
      c = await this.ligar(); if (this.conta) await c.bind(this.conta, this.senha);
      achados = (await c.search(this.base, { scope: 'sub', filter: this.filtro.replaceAll('{login}', () => escapar(login)), sizeLimit: 2, attributes: ['objectGUID', 'entryUUID', 'ipaUniqueID', 'sAMAccountName', 'userPrincipalName', 'uid', 'displayName', 'cn', 'mail', 'memberOf'], explicitBufferAttributes: ['objectGUID'] })).searchEntries;
      if (achados.length !== 1) { if (achados.length) log('aviso', 'mais de uma pessoa no diretório para o mesmo login', {}); return null; }
      const [e] = achados; if (!e.dn) return null;
      const grupos = lista(e.memberOf).map(String); if (this.baseGrupos) for (const g of (await c.search(this.baseGrupos, { scope: 'sub', filter: this.filtroGrupos.replaceAll('{dn}', () => escapar(e.dn)), attributes: ['cn'], sizeLimit: 1000 })).searchEntries) grupos.push(g.dn);
      const outro = await this.ligar(); try { await outro.bind(e.dn, senha); } catch (x) { if (typeof x.code === 'number' && x.code > 0 && ![51, 52, 80].includes(x.code)) return null; throw x; } finally { await outro.unbind().catch(() => {}); }
      const guid = lista(e.objectGUID)[0], fixo = guid?.length ? Buffer.from(guid).toString('hex') : texto(e.entryUUID) || texto(e.ipaUniqueID) || e.dn.toLowerCase();
      return { ext: `ldap|${fixo}`, origem: 'ldap|', chaves: [fixo, texto(e.userPrincipalName), texto(e.sAMAccountName), texto(e.uid)].filter(Boolean), login: texto(e.sAMAccountName) || texto(e.uid) || login, nome: texto(e.displayName) || texto(e.cn) || login, email: texto(e.mail), grupos: grupos.flatMap(g => [g, cn(g)].filter(Boolean)) };
    } catch (e) {
      if (e.code === 4) return null; /* passou do limite: login ambíguo */
      log('erro', 'diretório LDAP indisponível', { erro: String(e.message).slice(0, 200) }); throw new Erro('O diretório da organização não respondeu. Tente de novo em instantes.', 503);
    } finally { await c?.unbind().catch(() => {}); }
  }
}
