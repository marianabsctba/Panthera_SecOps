# Cobertura funcional

Comparação com o que a documentação pública do Archer descreve para resposta a incidentes e violações e para a plataforma. O Panthera SecOps é independente: código, telas e textos foram escritos do zero, sem ligação com o fabricante. As marcas citadas são dos seus donos.

**Sim**: faz o equivalente. **Parte**: faz o principal, com a diferença descrita. **Não**: não tem.

## Resposta a incidentes e violações

| Recurso | Tem | Observação |
| --- | --- | --- |
| Alertas do SIEM agregados em incidentes | Sim | Feed pronto para o Wazuh. Outros SIEM por mapeamento de campos |
| Eventos de segurança | Sim | |
| Incidentes com N1, N2, perícia, remediação e fechamento | Sim | Workflow editável |
| Investigações, perícia e diário | Sim | Com cadeia de custódia |
| Procedimentos e tarefas a partir de biblioteca | Sim | Copiados ao classificar a ameaça |
| Achados e plano de correção | Sim | |
| Violação de dados, avaliação de risco e tarefas por área | Sim | Biblioteca voltada à LGPD |
| Notificações e árvores de acionamento | Sim | Registro e controle. Não disca nem envia SMS |
| Equipes, formação, treinamentos e contatos | Sim | |
| Controles e eficácia | Sim | |
| Catálogo corporativo (dispositivos, aplicações, empresas, unidades) | Sim | |
| SLA e tempo por etapa | Sim | |
| Painéis por papel | Sim | |
| Passagem de turno | Sim | |

## Plataforma

| Recurso | Tem | Observação |
| --- | --- | --- |
| Construtor de aplicações e subformulários | Sim | |
| Tipos de campo | Parte | Sem agendador nem relatório embutido no registro |
| Campos calculados | Parte | 36 funções. A lista fica no construtor |
| Regras por evento (mostrar, exigir, travar, filtrar, preencher) | Sim | Valem na tela e no servidor |
| Workflow com desenho | Sim | Início, parada, texto, avaliação, notificação, atualização, ação do usuário, espera e evento |
| Avisos na tela e por e-mail, e assinatura de relatório | Sim | |
| Permissão por aplicação, registro e campo | Sim | |
| Busca avançada, estatística e gráficos | Sim | |
| Relatórios pessoais e globais, painéis e espaços de trabalho | Sim | |
| Mapas | Sim | Mundo por país, Brasil por estado e pontos por latitude e longitude. Desenhados aqui, sem serviço de fora. Sem ruas nem busca de endereço |
| Exportação | Sim | CSV, XLSX e impressão pelo navegador |
| Mala direta em Word | Sim | Modelo DOCX por aplicação, para um registro, os marcados ou a busca. Sem imagem do registro e sem trecho condicional |
| Importação e alteração em massa | Sim | |
| Feeds de dados | Sim | Webhook, HTTP, RSS, arquivo, SFTP, FTPS, FTP, caixa de e-mail (IMAP) e consulta a PostgreSQL, MySQL, SQL Server e Oracle. JavaScript para o que não couber nos outros |
| Pacotes entre ambientes | Sim | Com simulação antes de aplicar |
| API REST | Parte | API própria e um conjunto no formato usado por integrações de GRC |
| Login único e contas pelo provedor | Sim | SAML 2.0, OpenID Connect, LDAP e SCIM 2.0 |
| Segundo fator | Sim | TOTP, com QR Code |
| Histórico e trilha de auditoria | Sim | |

## Fora do escopo

Auditoria interna, continuidade de negócios, terceiros, risco corporativo e as demais soluções não vêm prontas. O construtor permite criá-las.

## Fontes

- [Desenho do caso de uso de incidentes e violações](https://help.archerirm.cloud/use-cases/it-security-risk-management/itsrm-cibr-design)
- [Métricas de SLA](https://help.archerirm.cloud/use-cases/it-security-risk-management/itsrm-cibr-sla-metrics-using)
- [Tipos de campo](https://help.archerirm.cloud/docs/setting-up-and-maintaining-platform/building-applications-questionnaires-and-solutions/fields)
