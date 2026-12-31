/* API REST no formato que integrações de plataformas GRC já conhecem: login, metadados e conteúdo.
   Autenticação: Authorization: Archer session-id="TOKEN", com token de sessão ou token de API (pso_...). */
import { arr, DE_SISTEMA, Erro, TIPOS } from '../motor/plataforma.js';
import { executar } from '../motor/relatorios.js';

const ok = o => ({ Links: [], RequestedObject: o, IsSuccessful: true, ValidationMessages: [] }), NIVEL = 100000;
export const falha = e => ({ Links: [], RequestedObject: null, IsSuccessful: false, ValidationMessages: [{ Reason: e.message, Severity: 3, MessageKey: `Codigo:${e.codigo || 500}` }] });
export const tokenDe = cab => /session-id="?([^"\s]+)"?/.exec(cab.authorization || '')?.[1] || /^Bearer (pso_\S+)$/.exec(cab.authorization || '')?.[1];

export async function atender({ p, acesso, metodo, caminho, corpo, cab, url }) {
  if (metodo === 'POST' && caminho === 'core/security/login') {
    const s = await acesso.entrar(corpo.Username, corpo.Password); if (s.segundo) throw new Erro('Conta com segundo fator: use um token de API', 403); if (s.trocar) throw new Erro('Troque a senha na tela antes de usar a API', 403);
    return ok({ SessionToken: s.token, InstanceName: corpo.InstanceName || 'Panthera', UserId: s.id, ContextType: 0, UserConfig: { TimeZoneId: 'America/Sao_Paulo', LocaleId: 1046 }, Translate: false });
  }
  const token = tokenDe(cab), q = token?.startsWith('pso_') ? await acesso.porToken(token) : await acesso.quem(token);
  if (!q) throw new Erro('Sessão inválida ou vencida', 401); if (q.trocar || q.exigeMfa) throw new Erro('Conclua o acesso na tela antes de usar a API', 403);
  const u = p.ficha(q.id), apps = [...p.apps.values()].filter(a => a.tipo !== 'subformulario' && p.pode(u, a.id, 'R')), app = n => apps.find(x => x.num === +n) || (() => { throw new Erro('Aplicação não encontrada', 404); })();
  const metaApp = a => ({ Id: a.num, Name: a.nome, Alias: a.id, Type: a.tipo === 'questionario' ? 4 : 2, Status: 1, Description: a.descricao });
  const metaCampo = (a, c) => ({ Id: c.num, Name: c.nome, Alias: c.id, Type: TIPOS[c.tipo], LevelId: a.num + NIVEL, IsRequired: !!c.obrigatorio, IsCalculated: !!(c.formula || c.metrica), IsPrivate: !!c.privado, ...(c.opcoes ? { RelatedValuesListId: c.num, Values: c.opcoes.map(o => ({ Id: o.num, Name: o.nome, NumericValue: o.peso ?? null })) } : {}) });
  let m;
  if (metodo === 'POST' && caminho === 'core/security/logout') { await acesso.sair(token); return ok(null); }
  if (metodo === 'GET' && caminho === 'core/system/application') return apps.map(a => ok(metaApp(a)));
  if (metodo === 'GET' && (m = /^core\/system\/application\/(\d+)$/.exec(caminho))) return ok(metaApp(app(m[1])));
  if (metodo === 'GET' && (m = /^core\/system\/level\/module\/(\d+)$/.exec(caminho))) { const a = app(m[1]); return [ok({ Id: a.num + NIVEL, ModuleId: a.num, Name: a.nome, Alias: a.id })]; }
  if (metodo === 'GET' && (m = /^core\/system\/fielddefinition\/(application|level)\/(\d+)$/.exec(caminho))) { const a = app(m[1] === 'level' ? m[2] - NIVEL : m[2]); return a.campos.filter(c => p.leCampo(u, c)).map(c => ok(metaCampo(a, c))); }
  if (metodo === 'GET' && (m = /^contentapi\/([a-z0-9_]+)$/i.exec(caminho))) {
    const a = apps.find(x => x.id === m[1].toLowerCase()); if (!a) throw new Erro('Aplicação não encontrada', 404);
    const topo = Math.min(1000, Math.max(1, +url.searchParams.get('$top') || 100)), pula = Math.max(0, +url.searchParams.get('$skip') || 0), cs = a.campos.filter(c => p.leCampo(u, c) && !['historico', 'relacionados', 'permissao'].includes(c.tipo));
    if (pula % topo) throw new Erro('$skip precisa ser múltiplo de $top');
    const r = await executar(p.ler(u), { app: a.id, colunas: cs.map(c => c.id), ordem: [{ campo: 'codigo' }] }, { pagina: pula / topo + 1, tamanho: topo, max: 1000, total: false });
    return { value: r.linhas.map(l => ({ [`${a.id}_Id`]: l.id, ...Object.fromEntries(cs.map((c, i) => [c.id, ['numero', 'data'].includes(c.tipo) ? l.celulas[i].v ?? null : l.celulas[i].t])) })) };
  }
  if (metodo === 'GET' && (m = /^core\/content\/(\d+)$/.exec(caminho))) return ok(await conteudo(p, u, +m[1]));
  if (['POST', 'PUT'].includes(metodo) && caminho === 'core/content') {
    const c = corpo.Content; if (!c) throw new Erro('Falta o objeto Content');
    const alvo = metodo === 'PUT' ? await p.ler(u).pegar(c.Id) : null, a = alvo ? p.app(alvo.app) : [...p.apps.values()].find(x => x.num === c.LevelId - NIVEL); if (!a) throw new Erro('LevelId desconhecido', 404);
    const v = {}, x = f => f.Value;
    for (const [k, f] of Object.entries(c.FieldContents || {})) {
      const d = a.campos.find(y => y.num === +(f.FieldId ?? k)); if (!d) throw new Erro(`Campo ${k} não existe nesta aplicação`); if (DE_SISTEMA.includes(d.tipo)) continue;
      v[d.id] = d.tipo === 'lista' ? x(f)?.ValuesListIds ?? x(f) : d.tipo === 'usuarios' ? [...arr(x(f)?.UserList).map(y => `u:${y.ID ?? y.Id}`), ...arr(x(f)?.GroupList).map(y => `g:${y.ID ?? y.Id}`)] : d.tipo === 'ref' ? arr(x(f)).map(y => y.ContentID ?? y.ContentId ?? y) : d.tipo === 'ip' ? f.IpAddressBytes ?? x(f) : x(f);
    }
    return ok({ Id: (await p.trabalhar(u, w => w.salvar(a.id, alvo?.id, v, { origem: 'API' }))).id });
  }
  if (metodo === 'DELETE' && (m = /^core\/content\/(\d+)$/.exec(caminho))) { await p.trabalhar(u, w => w.excluir(+m[1])); return ok(+m[1]); }
  throw new Erro('Recurso não encontrado', 404);
}
async function conteudo(p, u, id) {
  const w = p.ler(u), r = await w.pegar(id), a = p.app(r.app), v = await w.vista(r), F = {};
  for (const c of a.campos) {
    if (!(c.id in v.valores) || ['historico', 'permissao'].includes(c.tipo)) continue;
    let x = v.valores[c.id];
    if (c.tipo === 'lista') x = x?.length ? { ValuesListIds: x.map(k => c.opcoes.find(o => o.id === k)?.num), OtherText: null } : null;
    if (['usuarios', 'criador'].includes(c.tipo)) x = { UserList: arr(x).filter(k => k[0] === 'u').map(k => ({ Id: +k.slice(2) })), GroupList: arr(x).filter(k => k[0] === 'g').map(k => ({ Id: k.slice(2) })) };
    if (c.tipo === 'relacionados') x = p.pode(u, c.app, 'R') ? [...(await w.titulos(await w.ligados(r.id, c.app, c.campo))).keys()] : [];
    if (['ref', 'relacionados'].includes(c.tipo)) x = arr(x).map(k => ({ ContentId: k, LevelId: p.app(c.alvo || c.app).num + NIVEL }));
    F[c.num] = { Type: TIPOS[c.tipo], FieldId: c.num, ...(c.tipo === 'ip' ? { IpAddressBytes: x } : { Value: x }) };
  }
  return { Id: r.id, LevelId: a.num + NIVEL, SequentialId: r.seq, Version: r.versao, LastUpdated: r.atualizado, FieldContents: F };
}
