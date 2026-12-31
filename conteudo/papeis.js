/* Grupos e papéis do caso de uso. O papel é dado ao grupo, nunca direto à pessoa. */
export const GRUPOS = [
  ['administradores', 'Administradores da plataforma'], ['n1', 'SOC: analistas N1'], ['n2', 'SOC: analistas N2'], ['coordenacao', 'SOC: coordenação de incidentes'], ['gestao_soc', 'SOC: gerência'], ['ciso', 'CISO'],
  ['juridico', 'Jurídico'], ['rh', 'Recursos Humanos'], ['negocio', 'Gestores de negócio'], ['compliance', 'Compliance e privacidade'], ['helpdesk', 'Suporte de TI'], ['auditoria', 'Auditoria interna'],
].map(([id, nome]) => ({ id, nome }));

const resp = ['incidentes', 'alertas', 'eventos', 'investigacoes', 'forense', 'diario', 'procedimentos', 'tarefas', 'achados'], bib = ['bib_procedimentos', 'bib_tarefas'];
const viol = ['violacoes', 'tarefas_violacao', 'aval_risco'], acion = ['arvores', 'hist_acionamento', 'bib_violacao'], eq = ['contatos', 'equipes', 'membros', 'certificacoes', 'treinamentos'], ctrl = ['controles', 'politicas', 'bib_perguntas'];
const cat = ['dispositivos', 'aplicacoes', 'armazenamento', 'tecnologias', 'ativos_info', 'produtos', 'instalacoes', 'unidades', 'divisoes', 'empresas'];
const da = (...p) => { const o = {}; for (const [apps, d] of p) for (const a of apps) o[a] = [...new Set((o[a] || '') + d)].join(''); return o; };
const P = (id, nome, grupos, acessos, paginas = [], descricao = '') => ({ id, nome, grupos, acessos, paginas, descricao });
export const PAPEIS = [
  P('administrador', 'Administrador do sistema', ['administradores'], {}, [], 'Acesso total. Não pode ser alterado nem excluído.'),
  P('analista_n1', 'Analista de resposta N1', ['n1'], da([resp, 'CRU'], [['violacoes'], 'C'], [['turnos'], 'CRU'], [bib, 'R'], [cat, 'R'], [ctrl, 'R'], [eq, 'R']), [], 'Trata a fila, reúne informação, resolve ou escala.'),
  P('analista_n2', 'Analista de resposta N2', ['n2'], da([resp, 'CRU'], [['violacoes'], 'C'], [['turnos'], 'CRU'], [bib, 'CRU'], [cat, 'R'], [ctrl, 'R'], [eq, 'R']), [], 'Perícia, malware e investigações com vários incidentes.'),
  P('coordenador', 'Coordenador de incidentes', ['coordenacao'], da([resp, 'CRUD'], [['violacoes'], 'C'], [['turnos'], 'CRUD'], [bib, 'CRUD'], [cat, 'RU'], [ctrl, 'R'], [eq, 'CRU']), ['fluxos'], 'Distribui o trabalho e cobra o SLA.'),
  P('gerente_soc', 'Gerente do SOC', ['gestao_soc'], da([resp, 'CRUD'], [viol, 'CRU'], [acion, 'CRUD'], [['turnos'], 'CRUD'], [bib, 'CRUD'], [cat, 'CRU'], [ctrl, 'CRUD'], [eq, 'CRUD']), ['feeds', 'fluxos', 'relatorios', 'paineis'], 'Responde pela operação do SOC.'),
  P('ciso', 'CISO', ['ciso'], da([resp, 'R'], [viol, 'R'], [acion, 'R'], [['turnos'], 'R'], [ctrl, 'R'], [eq, 'R'], [cat, 'R'], [['achados'], 'RU'], [['politicas'], 'RU']), [], 'Acompanha indicadores e incidentes críticos.'),
  P('juridico', 'Jurídico', ['juridico'], da([viol, 'CRU'], [acion, 'R'], [['incidentes', 'ativos_info'], 'R'], [['diario'], 'CR']), [], 'Impacto jurídico das violações.'),
  P('rh', 'Recursos Humanos', ['rh'], da([['violacoes', 'tarefas_violacao'], 'RU'], [['diario'], 'CR']), [], 'Casos com conduta de funcionários.'),
  P('negocio', 'Gestor de negócio', ['negocio'], da([['violacoes', 'tarefas_violacao'], 'RU'], [cat, 'R']), [], 'Impacto na área de negócio.'),
  P('compliance', 'Compliance e privacidade', ['compliance'], da([viol, 'CRUD'], [acion, 'CRUD'], [['incidentes', 'investigacoes', 'achados', 'contatos', 'ativos_info', 'politicas'], 'R'], [['diario'], 'CRU'], [['bib_perguntas'], 'CRU']), [], 'Lidera violações e análise regulatória.'),
  P('helpdesk', 'Suporte de TI', ['helpdesk'], da([['achados'], 'RU'], [cat, 'RU']), [], 'Corrige os achados recebidos.'),
  P('auditor', 'Auditoria interna', ['auditoria'], da([resp, 'R'], [viol, 'R'], [acion, 'R'], [bib, 'R'], [ctrl, 'R'], [eq, 'R'], [cat, 'R'], [['turnos'], 'R']), ['auditoria'], 'Lê tudo que o papel permite, sem alterar.'),
];
