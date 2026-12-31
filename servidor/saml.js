/* Login único SAML 2.0. A biblioteca confere assinatura, emissor, destino e validade. Aqui ficam as recusas que não dependem dela. */
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { SAML } from '@node-saml/node-saml';
import { DOMParser } from '@xmldom/xmldom';
import { Erro } from '../motor/base.js';
import { log } from './log.js';

const ASSINA = new Set(['http://www.w3.org/2001/04/xmldsig-more#rsa-sha256', 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha384', 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha512']);
const RESUME = new Set(['http://www.w3.org/2001/04/xmlenc#sha256', 'http://www.w3.org/2001/04/xmldsig-more#sha384', 'http://www.w3.org/2001/04/xmlenc#sha512']);
const TRANSFORMA = new Set(['http://www.w3.org/2000/09/xmldsig#enveloped-signature', 'http://www.w3.org/2001/10/xml-exc-c14n#']);
const PROTOCOLO = 'urn:oasis:names:tc:SAML:2.0:protocol', ASSERCAO = 'urn:oasis:names:tc:SAML:2.0:assertion', META = 'urn:oasis:names:tc:SAML:2.0:metadata', DSIG = 'http://www.w3.org/2000/09/xmldsig#';
const CAMPOS = {
  grupos: ['groups', 'memberOf', 'http://schemas.microsoft.com/ws/2008/06/identity/claims/groups', 'http://schemas.xmlsoap.org/claims/Group', 'http://schemas.microsoft.com/ws/2008/06/identity/claims/role', 'Role'],
  nome: ['displayName', 'http://schemas.microsoft.com/identity/claims/displayname', 'name', 'cn', 'urn:oid:2.16.840.1.113730.3.1.241', 'urn:oid:2.5.4.3', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name'],
  email: ['email', 'mail', 'urn:oid:0.9.2342.19200300.100.1.3', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress'],
  login: ['username', 'uid', 'urn:oid:0.9.2342.19200300.100.1.1', 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/upn'],
};
const todos = (no, local, ns) => { const l = no.getElementsByTagNameNS(ns || '*', local); return Array.from({ length: l.length }, (_, i) => l.item(i)); };
function lerXml(texto) {
  if (/<!DOCTYPE|<!ENTITY/i.test(texto)) throw new Error('DOCTYPE não é aceito');
  const falha = m => { throw new Error(`XML inválido: ${String(m).slice(0, 120)}`); };
  const d = new DOMParser({ errorHandler: { warning: falha, error: falha, fatalError: falha } }).parseFromString(texto, 'text/xml'); if (!d?.documentElement) falha('vazio'); return d;
}
/* Recusa antes de conferir a assinatura tudo o que permite trocar o conteúdo assinado por outro. */
export function inspecionar(texto) {
  const d = lerXml(texto), raiz = d.documentElement, nega = m => { throw new Error(m); };
  if (raiz.localName !== 'Response' || raiz.namespaceURI !== PROTOCOLO) nega('a raiz não é uma resposta SAML');
  const ids = new Set(), anda = no => { for (let f = no.firstChild; f; f = f.nextSibling) { if (![1, 3].includes(f.nodeType)) nega('comentário ou instrução no meio da resposta'); if (f.nodeType === 1) { for (const k of ['ID', 'Id', 'id', 'AssertionID']) { const v = f.getAttribute(k); if (v) { if (ids.has(v)) nega('identificador repetido'); ids.add(v); } } anda(f); } } };
  if (raiz.getAttribute('ID')) ids.add(raiz.getAttribute('ID')); anda(raiz);
  if (todos(raiz, 'EncryptedAssertion').length) nega('asserção cifrada não é aceita');
  const as = todos(raiz, 'Assertion'); if (!as.length) nega('sem asserção: o provedor não autenticou a pessoa');
  if (as.length !== 1 || as[0].parentNode !== raiz || as[0].namespaceURI !== ASSERCAO) nega('mais de uma asserção ou asserção fora do lugar');
  const [a] = as; for (const s of todos(raiz, 'Signature')) if (s.namespaceURI !== DSIG || ![raiz, a].includes(s.parentNode)) nega('assinatura fora do lugar');
  if (!todos(a, 'Signature', DSIG).length) nega('asserção sem assinatura');
  for (const [nome, ok] of [['SignatureMethod', ASSINA], ['DigestMethod', RESUME], ['Transform', TRANSFORMA], ['CanonicalizationMethod', new Set([...TRANSFORMA].slice(1))]]) for (const x of todos(raiz, nome)) if (!ok.has(x.getAttribute('Algorithm'))) nega(`algoritmo recusado em ${nome}`);
  for (const s of todos(raiz, 'SignedInfo')) if (todos(s, 'Reference').length !== 1) nega('assinatura com mais de uma referência');
  const pedido = raiz.getAttribute('InResponseTo'), cs = todos(a, 'SubjectConfirmationData');
  if (!pedido || !cs.length || cs.some(c => c.getAttribute('InResponseTo') !== pedido)) nega('a resposta não corresponde a um pedido feito aqui');
  return pedido;
}
export function lerMetadados(texto) {
  const d = lerXml(texto), idp = todos(d, 'IDPSSODescriptor', META); if (idp.length !== 1) throw new Error('Os metadados precisam ter exatamente um provedor de identidade');
  const emissor = idp[0].parentNode.getAttribute('entityID'), entrada = todos(idp[0], 'SingleSignOnService', META).find(x => x.getAttribute('Binding') === 'urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect')?.getAttribute('Location');
  const certs = todos(idp[0], 'KeyDescriptor', META).filter(k => k.getAttribute('use') !== 'encryption').flatMap(k => todos(k, 'X509Certificate', DSIG)).map(c => c.textContent.replace(/\s/g, '')).filter(Boolean);
  if (!emissor || !entrada || !certs.length) throw new Error('Os metadados não têm emissor, endereço de entrada por redirecionamento ou certificado');
  if (!/^https:\/\//.test(entrada) && !/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(entrada)) throw new Error('O endereço de entrada precisa ser HTTPS');
  return { emissor, entrada, certs: [...new Set(certs)] };
}

export class Saml {
  constructor(banco, env) { this.b = banco; this.fonte = env.SAML_METADADOS; this.nome = env.SAML_NOME || 'login único'; this.campos = { ...CAMPOS, ...(env.SAML_CAMPO_GRUPOS ? { grupos: [env.SAML_CAMPO_GRUPOS] } : {}), id: env.SAML_CAMPO_ID ? [env.SAML_CAMPO_ID] : [] }; this.base = `${env.URL_PUBLICA.replace(/\/$/, '')}/api/saml`; }
  static configurado(env) { return !!(env.SAML_METADADOS && env.URL_PUBLICA); }
  async metadados() {
    if (this.meta?.ate > Date.now()) return this.meta;
    try {
      let t; if (/^https?:/.test(this.fonte)) { if (!/^https:/.test(this.fonte) && !/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(this.fonte)) throw new Error('SAML_METADADOS exige HTTPS'); const r = await fetch(this.fonte, { redirect: 'error', signal: AbortSignal.timeout(10000) }); if (!r.ok) throw new Error(`resposta ${r.status}`); t = await r.text(); } else t = await fs.promises.readFile(this.fonte, 'utf8');
      return this.meta = { ...lerMetadados(t), ate: Date.now() + 36e5 };
    } catch (e) { log('erro', 'metadados SAML indisponíveis', { erro: e.message }); if (this.meta) { this.meta.ate = Date.now() + 6e4; return this.meta; } throw new Erro('O login único não está disponível. Avise a administração.', 502); }
  }
  /* O pedido fica no banco: a resposta pode chegar em outro nó. */
  cliente(m, aoGuardar = () => {}) {
    return new SAML({
      entryPoint: m.entrada, idpCert: m.certs, idpIssuer: m.emissor, issuer: this.base, audience: this.base, callbackUrl: `${this.base}/volta`, wantAssertionsSigned: true, wantAuthnResponseSigned: false, identifierFormat: null, disableRequestedAuthnContext: true, acceptedClockSkewMs: 60000, maxAssertionAgeMs: 6e5, validateInResponseTo: 'always', requestIdExpirationPeriodMs: 6e5,
      rejectReplayedAssertions: true, cacheProvider: {
        saveAsync: async (k, v) => { await this.b.q("INSERT INTO idas(id,dados,vence) VALUES($1,$2,now()+interval '10 minutes')", [`saml:${k}`, { v }]); aoGuardar(k); return { value: v, createdAt: Date.now() }; },
        getAsync: async k => (await this.b.um('SELECT dados FROM idas WHERE id=$1 AND vence>now()', [`saml:${k}`]))?.dados.v ?? null,
        consumeAsync: async k => (await this.b.um('DELETE FROM idas WHERE id=$1 AND vence>now() RETURNING dados', [`saml:${k}`]))?.dados.v ?? null,
        removeAsync: async k => (await this.b.um('DELETE FROM idas WHERE id=$1 RETURNING id', [`saml:${k}`])) && k,
        saveIfAbsentAsync: async (k, v, ate) => !!await this.b.um('INSERT INTO idas(id,dados,vence) VALUES($1,$2,$3) ON CONFLICT(id) DO UPDATE SET vence=excluded.vence WHERE idas.vence<now() RETURNING id', [`vista:${createHash('sha256').update(k).digest('hex')}`, { v }, new Date(ate)]),
      },
    });
  }
  async ir() { const m = await this.metadados(); let pedido; const url = await this.cliente(m, k => { pedido = k; }).getAuthorizeUrlAsync('', {}); return { url, pedido }; }
  /* Confere a resposta e devolve quem é a pessoa. Cada pedido vale uma vez, mesmo com duas respostas ao mesmo tempo em nós diferentes. */
  async conferir(resposta) {
    let motivo;
    try {
      if (typeof resposta !== 'string' || !resposta) throw new Error('resposta vazia');
      const pedido = inspecionar(Buffer.from(resposta, 'base64').toString('utf8')), m = await this.metadados(), { profile: x } = await this.cliente(m).validatePostResponseAsync({ SAMLResponse: resposta });
      if (!x) throw new Error('sem identificação');
      const at = x.attributes || {}, um = k => { for (const n of this.campos[k]) if (Object.hasOwn(at, n)) { const v = [].concat(at[n]).find(y => typeof y === 'string' && y.trim()); if (v) return v.trim(); } return null; };
      const passageiro = /:transient$/.test(x.nameIDFormat || ''), id = this.campos.id.length ? um('id') : passageiro ? null : x.nameID;
      if (!id) { log('aviso', 'SAML sem identificador fixo', {}); throw new Erro('O provedor não enviou um identificador fixo. Avise a administração.', 403); }
      const g = this.campos.grupos.find(n => Object.hasOwn(at, n)), email = um('email') || (/@/.test(x.nameID || '') ? x.nameID : null);
      return { pedido, ext: `saml|${m.emissor}|${id}`, origem: `saml|${m.emissor}|`, chaves: [id, um('login')].filter(Boolean), login: um('login') || email || id, nome: um('nome') || email || id, email, grupos: g ? [].concat(at[g]).filter(y => typeof y === 'string') : [] };
    } catch (e) { if (e instanceof Erro) throw e; motivo = e.message; }
    log('aviso', 'resposta SAML recusada', { motivo: String(motivo).slice(0, 200) }); throw new Erro('O login único foi recusado. Tente de novo.', 401);
  }
  async descricao() { const m = await this.metadados().catch(() => null); return this.cliente(m || { entrada: this.base, certs: ['x'], emissor: '' }).generateServiceProviderMetadata(null, null); }
}
