/* E-mail por SMTP. Configuração só por variável de ambiente. */
import nodemailer from 'nodemailer';
export function criarCorreio(env = process.env) {
  if (!env.SMTP_URL || !env.SMTP_DE) return null;
  const t = nodemailer.createTransport(env.SMTP_URL, { connectionTimeout: 10000, socketTimeout: 20000 }), base = env.URL_PUBLICA?.replace(/\/$/, '');
  return { enviar: ({ para, assunto, corpo, registro, anexo }) => t.sendMail({ from: env.SMTP_DE, to: para, subject: String(assunto).replace(/[\r\n]+/g, ' ').slice(0, 300), text: `${corpo || ''}${registro && base ? `\n\nAbrir: ${base}/#/registro/${registro}` : ''}\n\nPanthera SecOps`, ...(anexo ? { attachments: [{ filename: anexo.nome, content: anexo.texto }] } : {}) }) };
}
