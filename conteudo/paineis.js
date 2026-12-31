/* Relatórios, painéis por papel, espaços de trabalho e feeds da solução. */
const c = (campo, op, valor) => ({ campo, op, valor });
const ABERTO = c('status', 'diferente', ['fechado', 'invalido']);
const R = (id, app, nome, o) => ({ id, app, nome, escopo: 'global', descricao: '', filtros: [], exibicao: o.agrupar ? 'colunas' : 'tabela', ...o });
const G = (campo, parte) => ({ campo, ...(parte ? { parte } : {}) }), n = { op: 'contar' }, ord = (campo, desc) => ({ campo, desc: !!desc });
export const RELATORIOS = [
  R('inc_abertos', 'incidentes', 'Incidentes em aberto', { filtros: [ABERTO], colunas: ['titulo', 'prioridade', 'status', 'responsavel', 'prazo', 'sla'], ordem: [ord('prioridade'), ord('prazo')] }),
  R('inc_abertos_n', 'incidentes', 'Incidentes em aberto', { filtros: [ABERTO], estatistica: n, exibicao: 'numero' }),
  R('inc_criticos_n', 'incidentes', 'Críticos em aberto', { filtros: [ABERTO, c('prioridade', 'igual', ['critica'])], estatistica: n, exibicao: 'numero', cor: 'ruim' }),
  R('inc_estourados_n', 'incidentes', 'SLA estourado em aberto', { filtros: [ABERTO, c('sla', 'igual', ['estourado'])], estatistica: n, exibicao: 'numero', cor: 'ruim' }),
  R('inc_sem_dono_n', 'incidentes', 'Sem responsável', { filtros: [ABERTO, c('responsavel', 'vazio')], estatistica: n, exibicao: 'numero', cor: 'atencao' }),
  R('inc_sem_dono', 'incidentes', 'Incidentes sem responsável', { filtros: [ABERTO, c('responsavel', 'vazio')], colunas: ['titulo', 'prioridade', 'categoria', 'prazo', 'sla'], ordem: [ord('prioridade'), ord('prazo')] }),
  R('inc_tempo_n', 'incidentes', 'Tempo médio até encerrar', { filtros: [c('fechado_em', 'ultimosDias', 30), c('status', 'igual', ['fechado'])], estatistica: { op: 'media', campo: 'tempo_total' }, exibicao: 'numero', unidade: 'h', descricao: 'Encerrados nos últimos 30 dias' }),
  R('inc_semana', 'incidentes', 'Incidentes por semana e prioridade', { filtros: [c('criado', 'ultimosDias', 90)], agrupar: [G('criado', 'semana'), G('prioridade')], estatistica: n, exibicao: 'empilhadas' }),
  R('inc_categoria', 'incidentes', 'Incidentes por categoria de ameaça', { filtros: [c('criado', 'ultimosDias', 90)], agrupar: [G('categoria')], estatistica: n, exibicao: 'barras' }),
  R('inc_status', 'incidentes', 'Incidentes em aberto por status', { filtros: [ABERTO], agrupar: [G('status')], estatistica: n, exibicao: 'barras' }),
  R('inc_sla', 'incidentes', 'Cumprimento do SLA', { filtros: [c('criado', 'ultimosDias', 90), c('fechado_em', 'naoVazio')], agrupar: [G('sla')], estatistica: n, exibicao: 'rosca' }),
  R('inc_carga', 'incidentes', 'Carga por analista N1', { filtros: [ABERTO, c('responsavel', 'naoVazio')], agrupar: [G('responsavel'), G('prioridade')], estatistica: n, exibicao: 'barrasEmpilhadas' }),
  R('inc_fila_n1', 'incidentes', 'Tempo médio na fila N1 por semana', { filtros: [c('criado', 'ultimosDias', 90), c('fechado_em', 'naoVazio')], agrupar: [G('criado', 'semana')], estatistica: { op: 'media', campo: 'fila_n1' }, exibicao: 'linhas', unidade: 'h' }),
  R('inc_impacto', 'incidentes', 'Categoria por impacto no negócio', { agrupar: [G('categoria'), G('impacto_negocio')], filtros: [c('impacto_negocio', 'naoVazio')], estatistica: n, exibicao: 'calor' }),
  R('inc_meus', 'incidentes', 'Meus incidentes', { filtros: [ABERTO, c('responsavel', 'usuarioAtual'), c('responsavel_n2', 'usuarioAtual')], logica: '1 E (2 OU 3)', colunas: ['titulo', 'prioridade', 'status', 'prazo', 'sla'], ordem: [ord('prazo')] }),
  R('inc_fila', 'incidentes', 'Fila do N1', { filtros: [c('status', 'igual', ['novo', 'atribuido', 'devolvido'])], colunas: ['titulo', 'prioridade', 'status', 'responsavel', 'prazo', 'sla'], ordem: [ord('prioridade'), ord('prazo')] }),
  R('inc_fila2', 'incidentes', 'Fila do N2', { filtros: [c('status', 'igual', ['escalado'])], colunas: ['titulo', 'prioridade', 'escalonamento', 'responsavel_n2', 'prazo', 'sla'], ordem: [ord('prioridade'), ord('prazo')] }),
  R('tar_minhas', 'tarefas', 'Minhas tarefas de resposta', { filtros: [c('status', 'igual', ['nao_iniciada', 'em_andamento']), c('responsavel', 'usuarioAtual')], colunas: ['nome', 'incidente', 'status'] }),
  R('tar_abertas', 'tarefas', 'Tarefas em aberto', { filtros: [c('status', 'igual', ['nao_iniciada', 'em_andamento']), c('incidente', 'naoVazio')], colunas: ['nome', 'incidente', 'responsavel', 'status'] }),
  R('inv_abertas', 'investigacoes', 'Investigações em aberto', { filtros: [c('status', 'diferente', ['encerrada'])], colunas: ['titulo', 'tipo', 'status', 'responsavel'] }),
  R('ale_dia', 'alertas', 'Alertas por dia', { filtros: [c('ocorrido', 'ultimosDias', 30)], agrupar: [G('ocorrido', 'dia')], estatistica: n, exibicao: 'colunas' }),
  R('ale_sev', 'alertas', 'Alertas por severidade', { filtros: [c('ocorrido', 'ultimosDias', 30)], agrupar: [G('severidade')], estatistica: n, exibicao: 'rosca' }),
  R('ale_pais', 'alertas', 'Alertas por país de origem', { filtros: [c('ocorrido', 'ultimosDias', 30), c('pais', 'naoVazio')], agrupar: [G('pais')], estatistica: n, exibicao: 'mapa', base: 'mundo' }),
  R('ale_uf', 'alertas', 'Alertas por estado', { filtros: [c('ocorrido', 'ultimosDias', 30), c('instalacao', 'naoVazio')], agrupar: [G('instalacao.uf')], estatistica: n, exibicao: 'mapa', base: 'brasil' }),
  R('ins_mapa', 'instalacoes', 'Mapa das instalações', { colunas: ['nome', 'tipo', 'cidade', 'latitude', 'longitude'], exibicao: 'mapa', pontos: { lat: 'latitude', lon: 'longitude' } }),
  R('ale_local', 'alertas', 'Alertas por instalação', { filtros: [c('ocorrido', 'ultimosDias', 30), c('instalacao', 'naoVazio')], agrupar: [G('instalacao')], estatistica: n, exibicao: 'barras' }),
  R('vio_ativas', 'violacoes', 'Violações em aberto', { filtros: [c('status', 'diferente', ['encerrada'])], colunas: ['nome', 'status', 'risco', 'titulares', 'prazo_anpd', 'lider'] }),
  R('vio_n', 'violacoes', 'Violações em aberto', { filtros: [c('status', 'diferente', ['encerrada'])], estatistica: n, exibicao: 'numero', cor: 'serio' }),
  R('vio_titulares', 'violacoes', 'Titulares afetados no ano', { filtros: [c('ciencia', 'ultimosDias', 365)], estatistica: { op: 'soma', campo: 'titulares' }, exibicao: 'numero' }),
  R('vio_norma', 'violacoes', 'Normas mais impactadas', { agrupar: [G('normas')], estatistica: n, exibicao: 'barras' }),
  R('vio_tipo', 'violacoes', 'Tipos de dado expostos', { agrupar: [G('tipos')], estatistica: n, exibicao: 'barras' }),
  R('vio_prazos', 'violacoes', 'Prazos na ANPD', { colunas: ['nome', 'status', 'prazo_anpd'], filtros: [c('prazo_anpd', 'naoVazio')], exibicao: 'calendario', dataEm: 'prazo_anpd' }),
  R('tvi_abertas', 'tarefas_violacao', 'Tarefas de violação em aberto', { filtros: [c('status', 'igual', ['nao_iniciada', 'em_andamento'])], colunas: ['nome', 'violacao', 'area', 'responsavel', 'status'] }),
  R('ach_abertos', 'achados', 'Achados em aberto', { filtros: [c('status', 'diferente', ['fechado', 'risco_aceito'])], colunas: ['nome', 'criticidade', 'tipo', 'status', 'responsavel', 'prazo'], ordem: [ord('criticidade'), ord('prazo')] }),
  R('ach_n', 'achados', 'Achados em aberto', { filtros: [c('status', 'diferente', ['fechado', 'risco_aceito'])], estatistica: n, exibicao: 'numero' }),
  R('ach_vencidos', 'achados', 'Achados vencidos', { filtros: [c('status', 'diferente', ['fechado', 'risco_aceito']), c('prazo', 'antesDeAgora')], estatistica: n, exibicao: 'numero', cor: 'ruim' }),
  R('ach_tipo', 'achados', 'Achados em aberto por tipo', { filtros: [c('status', 'diferente', ['fechado', 'risco_aceito'])], agrupar: [G('tipo'), G('criticidade')], estatistica: n, exibicao: 'barrasEmpilhadas' }),
  R('ctl_eficacia', 'controles', 'Eficácia dos controles', { filtros: [c('eficacia', 'naoVazio')], agrupar: [G('nome')], estatistica: { op: 'media', campo: 'eficacia' }, exibicao: 'barras', unidade: '%' }),
  R('cer_vencendo', 'certificacoes', 'Certificações a renovar', { filtros: [c('situacao', 'igual', ['vence', 'vencida'])], colunas: ['nome', 'contato', 'validade', 'situacao'] }),
  R('tur_ultimas', 'turnos', 'Últimas passagens de turno', { colunas: ['titulo', 'turno', 'sai', 'quando'], ordem: [ord('quando', true)] }),
];
const W = (relatorio, largura = 6) => ({ tipo: 'relatorio', relatorio, largura }), S = nome => ({ tipo: 'divisor', nome, largura: 12 });
const links = (nome, itens, largura = 12) => ({ tipo: 'links', nome, itens: itens.map(([n, para]) => ({ nome: n, para })), largura });
export const PAINEIS = [
  { id: 'gerente', nome: 'Gerência do SOC', grupos: ['gestao_soc', 'ciso', 'auditoria'], widgets: [W('inc_abertos_n', 3), W('inc_criticos_n', 3), W('inc_estourados_n', 3), W('inc_tempo_n', 3), W('inc_semana', 8), W('inc_sla', 4), W('inc_categoria', 6), W('ctl_eficacia', 6), S('De onde vêm os alertas'), W('ale_pais', 8), W('ale_sev', 4), W('ale_uf', 6), W('ale_local', 6), S('Impacto'), W('inc_impacto', 7), W('inc_fila_n1', 5)] },
  { id: 'n1', nome: 'Analista N1', grupos: ['n1'], widgets: [links('Ações rápidas', [['Registrar incidente', '#/novo/incidentes'], ['Registrar alerta', '#/novo/alertas'], ['Passar o turno', '#/novo/turnos'], ['Relatar violação', '#/novo/violacoes']]), W('inc_abertos_n', 3), W('inc_sem_dono_n', 3), W('inc_estourados_n', 3), W('inc_criticos_n', 3), W('inc_meus', 12), W('inc_fila', 12), W('tar_minhas', 6), W('tur_ultimas', 6), W('ale_dia', 8), W('ale_sev', 4)] },
  { id: 'n2', nome: 'Analista N2', grupos: ['n2'], widgets: [W('inc_fila2', 12), W('inc_meus', 7), W('inv_abertas', 5), W('tar_minhas', 6), W('inc_categoria', 6)] },
  { id: 'coordenacao', nome: 'Coordenação de incidentes', grupos: ['coordenacao', 'gestao_soc'], widgets: [W('inc_abertos_n', 3), W('inc_sem_dono_n', 3), W('inc_estourados_n', 3), W('inc_tempo_n', 3), W('inc_carga', 6), W('inc_status', 6), W('inc_sem_dono', 12), W('inc_abertos', 12), W('inv_abertas', 6), W('inc_fila_n1', 6)] },
  { id: 'violacao', nome: 'Resposta a violações', grupos: ['compliance', 'juridico', 'gestao_soc', 'ciso', 'rh', 'negocio'], widgets: [W('vio_n', 4), W('vio_titulares', 4), links('Ações rápidas', [['Relatar violação', '#/novo/violacoes'], ['Árvores de acionamento', '#/app/arvores']], 4), W('vio_ativas', 12), W('vio_norma', 6), W('vio_tipo', 6), W('tvi_abertas', 6), W('vio_prazos', 6)] },
  { id: 'helpdesk', nome: 'Suporte de TI', grupos: ['helpdesk', 'gestao_soc'], widgets: [W('ach_n', 3), W('ach_vencidos', 3), W('ach_tipo', 6), W('ach_abertos', 12)] },
  { id: 'equipe', nome: 'Equipe e controles', grupos: ['gestao_soc', 'coordenacao'], widgets: [W('ctl_eficacia', 6), W('cer_vencendo', 6), W('tur_ultimas', 6), W('inc_carga', 6)] },
];
export const ESPACOS = [
  { id: 'gestao', nome: 'Gestão', paineis: ['gerente', 'equipe'] }, { id: 'operacao', nome: 'Operação', paineis: ['n1', 'n2', 'coordenacao'] },
  { id: 'violacoes', nome: 'Violações', paineis: ['violacao'] }, { id: 'remediacao', nome: 'Remediação', paineis: ['helpdesk'] },
];
const wazuh = [
  { de: 'id', para: 'id_externo' }, { de: 'rule.description', para: 'titulo', padrao: 'Alerta sem descrição' }, { modelo: '{rule.id}', para: 'regra' }, { de: 'rule.level', para: 'severidade', faixas: [[13, 'critica'], [10, 'alta'], [6, 'media'], [0, 'baixa']], padrao: 'baixa' },
  { de: 'timestamp', para: 'ocorrido' }, { de: 'data.srcip', para: 'ip_origem' }, { de: 'agent.ip', para: 'ip_destino' }, { de: 'agent.name', para: 'equipamento' }, { de: 'data.dstuser', para: 'usuario' }, { de: 'GeoLocation.country_name', para: 'pais' }, { de: 'rule.mitre.technique.0', para: 'tatica' }, { de: 'decoder.name', para: 'fonte' }, { de: '_tudo', para: 'dados' },
];
export const FEEDS = [
  { id: 'wazuh', nome: 'Alertas do Wazuh', tipo: 'webhook', ativo: true, alvo: 'alertas', formato: 'json', politica: 'ambos', chave: ['id_externo'], mapa: wazuh, descricao: 'Recebe alertas por POST com o token do feed e junta os de severidade média ou maior em incidentes.',
    agregar: { campo: 'incidente', destino: 'incidentes', por: ['regra', 'equipamento'], janelaHoras: 24, minimo: { condicoes: [c('severidade', 'igual', ['critica', 'alta', 'media'])] }, aberto: { condicoes: [ABERTO] }, mapa: { titulo: 'titulo', origem: '=siem', ocorrido: 'ocorrido' }, marcar: { status: ['agregado'] } } },
  { id: 'csv_dispositivos', nome: 'Dispositivos por planilha', tipo: 'arquivo', ativo: true, alvo: 'dispositivos', formato: 'csv', politica: 'ambos', chave: ['nome'], mapa: [{ de: 'nome', para: 'nome' }, { de: 'ip', para: 'ip' }, { de: 'mac', para: 'mac' }, { de: 'sistema', para: 'sistema' }, { de: 'tipo', para: 'tipo' }, { de: 'criticidade', para: 'criticidade', padrao: 'media' }], descricao: 'Envie um CSV com as colunas nome, ip, mac, sistema, tipo e criticidade.' },
  { id: 'gerar_procedimentos', nome: 'Gerar procedimentos e tarefas de resposta', tipo: 'copia', ativo: true, fonte: 'bib_procedimentos', destino: 'procedimentos', vinculo: 'incidente', origem: 'modelo', compara: 'categoria', filtro: { condicoes: [c('situacao', 'igual', ['ativo'])] }, gatilho: { app: 'incidentes', campos: ['categoria'], compara: 'categoria' }, mapa: { nome: 'nome', categoria: 'categoria', fase: 'fase', descricao: 'descricao' },
    filhos: { fonte: 'bib_tarefas', pai: 'procedimento', destino: 'tarefas', vinculo: 'procedimento', tambem: 'incidente', mapa: { nome: 'nome', ordem: 'ordem', orientacao: 'orientacao' } }, dispensa: { campo: 'status', valor: ['nao_aplicavel'], volta: ['nao_iniciada'], se: ['nao_iniciada'] }, descricao: 'Ao escolher a categoria da ameaça, copia os procedimentos da biblioteca. Se a categoria sair, os não iniciados viram não aplicáveis.' },
  { id: 'gerar_tarefas_violacao', nome: 'Gerar tarefas da violação', tipo: 'copia', ativo: true, fonte: 'bib_violacao', destino: 'tarefas_violacao', vinculo: 'violacao', origem: 'modelo', compara: 'norma', filtro: { condicoes: [c('situacao', 'igual', ['ativo'])] }, gatilho: { app: 'violacoes', campos: ['normas'], compara: 'normas' }, mapa: { nome: 'nome', area: 'area', norma: 'norma', orientacao: 'descricao', obrigatoria: 'obrigatoria', responsavel: 'destino' }, dispensa: { campo: 'status', valor: ['nao_aplicavel'], volta: ['nao_iniciada'], se: ['nao_iniciada'] }, descricao: 'Ao escolher as normas impactadas, cria as tarefas de cada área.' },
];
