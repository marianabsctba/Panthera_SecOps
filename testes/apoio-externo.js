/* Provedor SAML e diretório LDAP mínimos, só para teste. */
import net from 'node:net';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { SignedXml } from 'xml-crypto';

const der = (t, ...p) => { const b = Buffer.concat(p.map(x => (Buffer.isBuffer(x) ? x : Buffer.from(x)))), n = b.length; return Buffer.concat([Buffer.from(n < 128 ? [t, n] : n < 256 ? [t, 0x81, n] : [t, 0x82, n >> 8, n & 255]), b]); };
export function certificado() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 }), alg = der(0x30, Buffer.from('06092a864886f70d01010b0500', 'hex')), nome = der(0x30, der(0x31, der(0x30, Buffer.from('0603550403', 'hex'), der(0x0c, 'teste'))));
  const tbs = der(0x30, der(0xa0, Buffer.from('020102', 'hex')), Buffer.from('020101', 'hex'), alg, nome, der(0x30, der(0x17, '250101000000Z'), der(0x17, '450101000000Z')), nome, publicKey.export({ type: 'spki', format: 'der' }));
  return { chave: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: der(0x30, tbs, alg, der(3, Buffer.from([0]), sign('sha256', tbs, privateKey))).toString('base64') };
}
const NS = 'xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion"', RSA256 = 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256', SHA256 = 'http://www.w3.org/2001/04/xmlenc#sha256';
export const metadados = (emissor, cert, entrada) => `<md:EntityDescriptor xmlns:md="urn:oasis:names:tc:SAML:2.0:metadata" entityID="${emissor}"><md:IDPSSODescriptor protocolSupportEnumeration="urn:oasis:names:tc:SAML:2.0:protocol"><md:KeyDescriptor use="signing"><ds:KeyInfo xmlns:ds="http://www.w3.org/2000/09/xmldsig#"><ds:X509Data><ds:X509Certificate>${cert}</ds:X509Certificate></ds:X509Data></ds:KeyInfo></md:KeyDescriptor><md:SingleSignOnService Binding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-Redirect" Location="${entrada}"/></md:IDPSSODescriptor></md:EntityDescriptor>`;
export function assercao({ emissor, sp, pedido, quem = 'zoe@exemplo.invalid', formato = 'urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress', grupos = ['n1'], id = `_${randomBytes(8).toString('hex')}`, inicio = -60, fim = 300, publico = sp }) {
  const h = s => new Date(Date.now() + s * 1000).toISOString();
  return `<saml:Assertion ${NS} ID="${id}" Version="2.0" IssueInstant="${h(inicio)}"><saml:Issuer>${emissor}</saml:Issuer><saml:Subject><saml:NameID Format="${formato}">${quem}</saml:NameID><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData InResponseTo="${pedido}" NotOnOrAfter="${h(fim)}" Recipient="${sp}/volta"/></saml:SubjectConfirmation></saml:Subject><saml:Conditions NotBefore="${h(inicio)}" NotOnOrAfter="${h(fim)}"><saml:AudienceRestriction><saml:Audience>${publico}</saml:Audience></saml:AudienceRestriction></saml:Conditions><saml:AuthnStatement AuthnInstant="${h(inicio)}"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:Password</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement><saml:AttributeStatement><saml:Attribute Name="displayName"><saml:AttributeValue>Zoe Silva</saml:AttributeValue></saml:Attribute><saml:Attribute Name="groups">${grupos.map(g => `<saml:AttributeValue>${g}</saml:AttributeValue>`).join('')}</saml:Attribute></saml:AttributeStatement></saml:Assertion>`;
}
export function assinar(xml, chave, { alg = RSA256, resumo = SHA256, id = / ID="([^"]+)"/.exec(xml)[1] } = {}) {
  const s = new SignedXml({ privateKey: chave, signatureAlgorithm: alg, canonicalizationAlgorithm: 'http://www.w3.org/2001/10/xml-exc-c14n#' }); if (alg.includes('hmac')) s.enableHMAC();
  s.addReference({ xpath: `//*[@ID='${id}']`, digestAlgorithm: resumo, transforms: ['http://www.w3.org/2000/09/xmldsig#enveloped-signature', 'http://www.w3.org/2001/10/xml-exc-c14n#'] });
  s.computeSignature(xml, { location: { reference: `//*[@ID='${id}']/*[local-name(.)='Issuer']`, action: 'after' } }); return s.getSignedXml();
}
export const resposta = (corpo, { emissor, sp, pedido, antes = '', status = 'Success' }) => `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" ${NS} ID="_r1" Version="2.0" IssueInstant="${new Date().toISOString()}" Destination="${sp}/volta" InResponseTo="${pedido}"><saml:Issuer>${emissor}</saml:Issuer>${antes}<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:${status}"/></samlp:Status>${corpo}</samlp:Response>`;

/* ---------- LDAP: bind, busca e filtros de igualdade com E e OU ---------- */
function ler(b, i = 0) { const t = b[i]; let n = b[i + 1], c = i + 2; if (n & 0x80) { const k = n & 0x7f; n = b.readUIntBE(c, k); c += k; } return c + n > b.length ? null : { t, v: b.subarray(c, c + n), fim: c + n }; }
const filhos = b => { const r = []; for (let i = 0; i < b.length;) { const x = ler(b, i); r.push(x); i = x.fim; } return r; };
const casa = (f, e) => { if (f.t === 0xa1) return filhos(f.v).some(x => casa(x, e)); if (f.t === 0xa0) return filhos(f.v).every(x => casa(x, e)); if (f.t === 0x87) return Object.keys(e).some(k => k.toLowerCase() === f.v.toString().toLowerCase()); if (f.t !== 0xa3) return false; const [k, v] = filhos(f.v).map(x => x.v.toString().toLowerCase()); return Object.entries(e).some(([n, l]) => n.toLowerCase() === k && [].concat(l).some(x => String(x).toLowerCase() === v)); };
export async function servidorLdap(pessoas) {
  const s = { binds: [], buscas: 0, fora: false }, srv = net.createServer(k => {
    if (s.fora) return k.destroy(); let b = Buffer.alloc(0); k.on('error', () => {}); k.on('data', d => {
      b = Buffer.concat([b, d]); for (let m; b.length > 1 && (m = ler(b)); b = b.subarray(m.fim)) {
        const [id, op] = filhos(m.v), manda = (t, ...p) => k.write(der(0x30, der(2, id.v), der(t, ...p))), fim = (t, c) => manda(t, der(10, Buffer.from([c])), der(4, ''), der(4, ''));
        if (op.t === 0x60) { const [, dn, senha] = filhos(op.v).map(x => x.v.toString()); s.binds.push([dn, senha.length]); const e = pessoas.find(x => x.dn.toLowerCase() === dn.toLowerCase()); fim(0x61, !senha || e?.senha === senha ? 0 : 49); }
        else if (op.t === 0x63) { s.buscas++; const p = filhos(op.v), base = p[0].v.toString().toLowerCase(), max = p[3].v.readUIntBE(0, p[3].v.length), l = pessoas.filter(e => e.dn.toLowerCase().endsWith(base) && casa(p[6], e.at)); for (const e of max ? l.slice(0, max) : l) manda(0x64, der(4, e.dn), der(0x30, ...Object.entries(e.at).map(([n, v]) => der(0x30, der(4, n), der(0x31, ...[].concat(v).map(x => der(4, x))))))); fim(0x65, max && l.length > max ? 4 : 0); }
        else if (op.t === 0x42) k.end();
      }
    });
  }); await new Promise(r => srv.listen(0, '127.0.0.1', r)); s.url = `ldap://127.0.0.1:${srv.address().port}`; s.fechar = () => new Promise(r => srv.close(r)); return s;
}
