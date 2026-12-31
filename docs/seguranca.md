# Segurança

Achou uma falha? Use **Security, Report a vulnerability** neste repositório. Não abra issue pública.

| Assunto | Como é |
| --- | --- |
| Senha | scrypt com sal por pessoa, tamanho mínimo e bloqueio após tentativas erradas. A resposta é a mesma para login inexistente |
| Segundo fator | TOTP, sem reuso de código, com 8 códigos de recuperação de uso único. A chave fica cifrada no banco e o QR Code é desenhado aqui, sem serviço de fora |
| Login único | OpenID Connect com PKCE, `state` e `nonce`. Assinatura, emissor, público e validade conferidos. O grupo de administradores nunca vem de fora |
| SAML 2.0 | Só aceita resposta a um pedido feito aqui, uma vez, no navegador que começou. A asserção precisa vir assinada com SHA-256 ou maior. Recusa asserção extra, assinatura fora do lugar, comentário, DOCTYPE e asserção cifrada |
| LDAP | LDAPS ou StartTLS com certificado conferido. A senha é conferida no diretório e não é guardada. Senha vazia não chega ao diretório e o login digitado não altera o filtro. Conta com senha local nunca é assumida por um login igual na rede |
| SCIM 2.0 | Token próprio de 32 caracteres ou mais. Só alcança contas e grupos que o provedor criou ou ligou, nunca conta com senha local nem o grupo de administradores. Desligar a conta encerra sessões e tokens na hora. Tudo vai para a auditoria |
| Feeds | A senha do servidor de origem fica cifrada com a `CHAVE_SEGREDOS`, não volta para a tela, não sai nos pacotes e precisa ser digitada de novo se o servidor ou o usuário mudar. TLS com certificado conferido, sem rebaixar sozinho. No SFTP, a senha só segue depois de conferir a impressão digital do servidor |
| Sessão | Só o resumo do token fica no banco. Cookie `HttpOnly` e `SameSite=Strict`. Vence por inatividade e por tempo máximo |
| Permissão | Por papel e aplicação, por registro e por campo. Vale na leitura, busca, total, gráfico, exportação, histórico e API |
| Pedido forjado | Toda escrita exige um cabeçalho próprio, além do `SameSite` |
| Página | CSP sem `unsafe-inline`, sem recurso de fora e sem `innerHTML` com dado de registro |
| Banco | Todo valor vai como parâmetro. Nome de campo só entra no SQL se existir no metadado |
| Fórmula | Interpretador próprio, sem `eval` |
| Feed em JavaScript | O código roda em um motor separado (QuickJS em WebAssembly), sem acesso a arquivo, processo, variável de ambiente ou rede. Só chama os endereços da lista, e não segue desvio. Tem limite de tempo, memória e pedidos. A senha não entra no código: o servidor a põe no pedido. Só administrador escreve ou testa |
| Exportação | Texto que começaria uma fórmula no Excel é neutralizado |
| Modelo do Word | Macro, objeto embutido, conteúdo ligado de fora e campo que busca dado são recusados no envio e na instalação de pacote. Tamanho descompactado tem limite |
| Documento gerado | Só traz o que a pessoa pode ler. Campo privado sai como "(restrito)". Valor do registro entra como texto puro. Cada geração fica na auditoria |
| Mapas | O desenho vem do próprio servidor: nenhuma coordenada sai da rede |
| Anexo | Baixado como arquivo, nunca aberto como página. SHA-256 registrado |
| Auditoria | Cada linha leva o resumo da anterior e o banco recusa alteração. A conferência acusa adulteração |

## O que isto não resolve

- Quem administra o PostgreSQL pode desligar a proteção da trilha e refazer a cadeia inteira. Envie os logs para outro sistema se isso importa.
- Os dados não são cifrados pela aplicação, fora as chaves do segundo fator e as senhas dos feeds. Cifre o disco e o backup.
- O remetente de um e-mail pode ser forjado. O filtro de remetentes de um feed organiza, não protege: confie só no que o seu servidor de e-mail já validou.
- Um feed de banco sempre desfaz a transação, mas o SQL Server não tem transação só de leitura. Use em todos os bancos uma conta que só lê.
- Não houve auditoria externa nem teste de invasão independente.
- Não há certificação. O projeto ajuda a organizar o trabalho, mas não garante conformidade com lei ou norma.
