/* Procedimentos por tipo de ameaça e tarefas por norma. Textos próprios, com as fases do NIST SP 800-61. */
export const PROCEDIMENTOS = [
  ['Phishing: contenção', ['phishing'], 'contencao', [['Recolher o e-mail original com cabeçalhos', 'Guarde o arquivo .eml, não um encaminhamento.'], ['Buscar a mesma mensagem nas outras caixas', 'Pesquise por remetente, assunto e link.'], ['Remover a mensagem das caixas', ''], ['Bloquear domínio, link e remetente', ''], ['Trocar a senha e encerrar as sessões de quem clicou', 'Confira também regras de encaminhamento criadas na caixa.']]],
  ['Phishing: orientação às pessoas', ['phishing'], 'pos_incidente', [['Avisar as áreas que receberam', ''], ['Agradecer a quem reportou', 'Reforça o hábito de reportar.']]],
  ['Malware: isolamento e análise', ['malware'], 'contencao', [['Isolar a máquina da rede pelo EDR', 'Não desligue: a memória é evidência.'], ['Coletar memória e disco', 'Registre o SHA-256 na cadeia de custódia.'], ['Identificar o hash e buscar nas outras máquinas', ''], ['Bloquear os endereços de comando e controle', '']]],
  ['Malware: erradicação', ['malware'], 'erradicacao', [['Remover persistência ou reinstalar a máquina', ''], ['Validar com varredura completa antes de devolver', '']]],
  ['Ransomware: primeiras horas', ['ransomware'], 'contencao', [['Isolar os segmentos afetados', ''], ['Desligar o acesso remoto e as contas privilegiadas suspeitas', ''], ['Proteger as cópias de segurança', 'Desconecte e confirme que estão íntegras.'], ['Acionar a árvore de comunicação de crise', ''], ['Identificar a família e procurar decifrador público', 'Consulte o projeto No More Ransom.']]],
  ['Ransomware: recuperação', ['ransomware'], 'recuperacao', [['Definir a ordem de retorno por criticidade', ''], ['Restaurar em ambiente limpo e testar', ''], ['Trocar todas as credenciais privilegiadas', ''], ['Avaliar se houve cópia de dados', 'Havendo indício, relate uma violação de dados.']]],
  ['Acesso indevido: contenção da conta', ['acesso_indevido', 'forca_bruta'], 'contencao', [['Bloquear a conta e encerrar as sessões', ''], ['Levantar o que a conta acessou', ''], ['Exigir segundo fator na volta', ''], ['Bloquear a origem quando fizer sentido', '']]],
  ['Exfiltração: medir o que saiu', ['exfiltracao_de_dados'], 'deteccao_e_analise', [['Estimar volume e destino pelos registros de rede', ''], ['Identificar os ativos de informação', ''], ['Bloquear o canal de saída', ''], ['Relatar a violação de dados se houver dado protegido', '']]],
  ['Negação de serviço: mitigação', ['negacao_de_servico'], 'contencao', [['Acionar o provedor ou a proteção contra DDoS', ''], ['Limitar taxa e filtrar origens', ''], ['Avisar as áreas afetadas', '']]],
  ['Vulnerabilidade explorada: correção', ['exploracao_de_vulnerabilidade'], 'erradicacao', [['Aplicar a correção ou o contorno do fabricante', ''], ['Procurar sinais de exploração anterior', 'Olhe desde a data em que a falha ficou pública.'], ['Verificar outros sistemas com a mesma versão', '']]],
  ['Ameaça interna: apuração discreta', ['ameaca_interna'], 'deteccao_e_analise', [['Restringir o registro às pessoas necessárias', ''], ['Envolver o jurídico e o RH antes de qualquer abordagem', ''], ['Preservar registros e equipamentos', '']]],
  ['Configuração insegura: correção', ['configuracao_insegura'], 'erradicacao', [['Fechar a exposição', ''], ['Verificar se alguém acessou enquanto esteve aberta', ''], ['Criar regra que detecte a volta do problema', '']]],
];
export const TAREFAS_VIOLACAO = [
  ['Comunicar a ANPD', 'Comunicar o incidente que possa causar risco ou dano relevante, em até três dias úteis da ciência (LGPD, art. 48, e Resolução CD/ANPD 15/2024).', ['lgpd'], 'juridico', 'sim', 'g:juridico'],
  ['Comunicar os titulares', 'Comunicar as pessoas afetadas em linguagem simples, no mesmo prazo da ANPD.', ['lgpd'], 'comunicacao', 'sim', 'g:compliance'],
  ['Registrar o incidente internamente', 'Guardar o registro do incidente mesmo quando não houver comunicação. A Resolução CD/ANPD 15/2024 pede ao menos cinco anos.', ['lgpd'], 'privacidade_e_compliance', 'sim', 'g:compliance'],
  ['Notificar a autoridade de controle europeia', 'Notificar em até 72 horas da ciência, salvo se for improvável o risco às pessoas (GDPR, art. 33).', ['gdpr'], 'juridico', 'sim', 'g:juridico'],
  ['Avaliar a comunicação aos titulares na Europa', 'Obrigatória quando o risco for elevado (GDPR, art. 34).', ['gdpr'], 'privacidade_e_compliance', 'sim', 'g:compliance'],
  ['Avisar adquirente e bandeiras', 'Seguir o plano de resposta exigido pelo PCI DSS e os procedimentos de cada bandeira.', ['pci'], 'negocio', 'sim', 'g:negocio'],
  ['Avaliar a contratação de perito forense PCI', 'O adquirente ou a bandeira pode exigir um PFI.', ['pci'], 'ti', 'nao', 'g:gestao_soc'],
  ['Comunicar o Banco Central', 'Para instituições autorizadas pelo BCB, avaliar a comunicação de incidente relevante prevista na Resolução CMN 4.893.', ['cmn4893'], 'juridico', 'sim', 'g:juridico'],
  ['Avaliar conduta de funcionários', 'Quando houver indício de ação interna.', ['lgpd', 'gdpr'], 'recursos_humanos', 'nao', 'g:rh'],
];
export const PERGUNTAS = [
  ['Existe segundo fator em todo acesso remoto?', 'controles', 'Sim, em todos = 0\nEm parte = 2\nNão = 4'],
  ['As cópias de segurança são testadas?', 'controles', 'A cada mês = 0\nUma vez por ano = 2\nNunca = 4'],
  ['O fornecedor avisa sobre incidentes em até 24 horas?', 'terceiros', 'Está no contrato = 0\nNa prática, sem contrato = 2\nNão = 4'],
];
