/* Servidor SFTP mínimo, com os arquivos em memória, só para teste. */
import { createHash } from 'node:crypto';
import ssh from 'ssh2';
const { Server, utils } = ssh, { STATUS_CODE: SC, flagsToString } = utils.sftp;
export async function servidorSftp({ usuario, senha }) {
  const par = utils.generateKeyPairSync('ed25519'), s = { arquivos: new Map(), senhas: [], leituras: 0 }, at = a => ({ mode: 0o100644, uid: 0, gid: 0, size: a.b.length, atime: a.t, mtime: a.t }); let t = 1000;
  s.por = (n, b) => s.arquivos.set(n, { b: Buffer.from(b), t: ++t }); s.impressao = `SHA256:${createHash('sha256').update(utils.parseKey(par.public).getPublicSSH()).digest('base64').replace(/=+$/, '')}`;
  const srv = new Server({ hostKeys: [par.private] }, k => {
    k.on('error', () => {}).on('authentication', c => { if (c.method !== 'password') return c.reject(['password']); s.senhas.push(c.password); return c.username === usuario && c.password === senha ? c.accept() : c.reject(['password']); });
    k.on('ready', () => k.on('session', ok => ok().on('sftp', ac => {
      const f = ac(), aberto = new Map(); let n = 0; const h = o => { const b = Buffer.alloc(4); b.writeUInt32BE(++n); aberto.set(n, o); return b; }, de = b => aberto.get(b.readUInt32BE(0)), limpa = p => p.replace(/^\.\//, ''), est = (id, p) => { const a = s.arquivos.get(limpa(p)); return a ? f.attrs(id, at(a)) : f.status(id, SC.NO_SUCH_FILE); };
      f.on('OPENDIR', (id, p) => f.handle(id, h({ pasta: limpa(p) }))).on('READDIR', (id, b) => { const o = de(b); if (o.lido) return f.status(id, SC.EOF); o.lido = true; const pre = o.pasta === '.' ? '' : `${o.pasta}/`; f.name(id, [...s.arquivos].filter(([k]) => k.startsWith(pre) && !k.slice(pre.length).includes('/')).map(([k, a]) => ({ filename: k.slice(pre.length), longname: k, attrs: at(a) }))); })
        .on('OPEN', (id, p, fl) => { const a = s.arquivos.get(limpa(p)); if (!a || flagsToString(fl) !== 'r') return f.status(id, SC.NO_SUCH_FILE); s.leituras++; f.handle(id, h(a)); s.aoAbrir?.(limpa(p)); }).on('READ', (id, b, o, l) => { const a = de(b); if (o >= a.b.length) return f.status(id, SC.EOF); f.data(id, a.b.subarray(o, o + l)); })
        .on('FSTAT', (id, b) => f.attrs(id, at(de(b)))).on('STAT', est).on('LSTAT', est).on('CLOSE', (id, b) => { aberto.delete(b.readUInt32BE(0)); f.status(id, SC.OK); }).on('REMOVE', (id, p) => f.status(id, s.arquivos.delete(limpa(p)) ? SC.OK : SC.NO_SUCH_FILE))
        .on('RENAME', (id, a, b) => { const x = s.arquivos.get(limpa(a)); if (!x || s.arquivos.has(limpa(b))) return f.status(id, SC.FAILURE); s.arquivos.delete(limpa(a)); s.arquivos.set(limpa(b), x); f.status(id, SC.OK); });
    })));
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); s.porta = srv.address().port; s.fechar = () => new Promise(r => srv.close(r)); return s;
}
