# Operação

## Subir com Docker

```sh
cp .env.exemplo .env     # preencha os segredos
docker compose up -d --build --wait
```

Abra http://localhost:8150 e entre com `admin` e a `SENHA_INICIAL`. A troca de senha é pedida no primeiro acesso.
Para mudar o número de nós, ajuste `NOS` (até 10) e rode o comando de novo. Para passar disso, aumente o `server-template` em `implantacao/haproxy.cfg`. `node implantacao/conferir.js` testa o login e a queda de um nó.

## Abrir na rede

O proxy atende só na própria máquina. Antes de abrir:

1. No `compose.yml`, monte o certificado com a chave em `/etc/haproxy/certificado.pem` e publique a porta 443 em 8443. No `implantacao/haproxy.cfg`, ative a linha de TLS.
2. No `.env`: `HTTPS=1`, `URL_PUBLICA=https://seu-endereco` e `HOSTS=seu-endereco`.
3. Em Administração, Parâmetros, exija o segundo fator.

## Variáveis

| Variável | Para que serve | Padrão |
| --- | --- | --- |
| `DATABASE_URL` | Conexão com o PostgreSQL (testado no 18), com a extensão `pg_trgm` | obrigatória |
| `CHAVE_SEGREDOS` | Cifra as chaves do segundo fator e as senhas dos feeds. Ao menos 32 caracteres. **Se perder, todos refazem o segundo fator e as senhas dos feeds são digitadas de novo** | |
| `SENHA_INICIAL` | Senha provisória do `admin`. Vazia, uma é sorteada e aparece no terminal | |
| `PORTA`, `ENDERECO` | Onde o nó escuta | `8150`, `127.0.0.1` |
| `HTTPS` | `1` quando o proxy tem TLS: cookie `Secure` e HSTS | `0` |
| `PROXY` | `1` para ler o IP em `X-Forwarded-For`. Só atrás de proxy que sobrescreve o cabeçalho | `0` |
| `HOSTS` | Nomes aceitos, separados por vírgula | |
| `URL_PUBLICA` | Endereço usado nos e-mails e no login único | |
| `CONEXOES` | Conexões com o banco por nó. A soma dos nós precisa caber no `max_connections` | `20` |
| `TAREFAS` | Tarefas simultâneas por nó. `0` deixa o nó só para a tela | `4` |
| `MAX_PEDIDOS` | Pedidos em curso por nó antes do 503 | `200` |
| `TOKEN_METRICAS` | Libera `/metricas` com `Authorization: Bearer` | desligado |
| `SMTP_URL`, `SMTP_DE` | E-mail. Exemplo: `smtps://usuario:senha@servidor:465` | desligado |
| `OIDC_EMISSOR`, `OIDC_CLIENTE`, `OIDC_SEGREDO`, `OIDC_NOME`, `OIDC_CAMPO_GRUPOS` | Login único. Volta em `URL_PUBLICA/api/oidc/volta` | desligado |
| `CA_EXTRA` | No Docker, certificado da autoridade interna: `/app/certificados/arquivo.pem`. Fora dele, use `NODE_EXTRA_CA_CERTS` | |
| `SCIM_TOKEN` | Liga o SCIM em `/scim/v2`. Ver [Contas pelo provedor](#contas-pelo-provedor-scim-20) | desligado |

## Login da organização

Os três jeitos podem ficar ligados juntos, e o `admin` local continua entrando mesmo com o provedor fora do ar. A pessoa precisa estar em ao menos um grupo que exista aqui. Em **Usuários e papéis > Grupos > Alterar**, informe como cada grupo se chama no diretório. Entra-se no grupo de administradores só por decisão feita aqui.

### SAML 2.0

| Variável | Para quê |
| --- | --- |
| `SAML_METADADOS` | Endereço HTTPS ou arquivo com os metadados do provedor. Relido a cada hora, para acompanhar a troca de certificado |
| `SAML_NOME` | Nome no botão "Entrar com" |
| `SAML_CAMPO_GRUPOS` | Atributo com os grupos, se não for um dos usuais (`groups`, `memberOf`, os do AD FS e do Entra ID) |
| `SAML_CAMPO_ID` | Atributo que identifica a pessoa para sempre. Sem ele, vale o NameID, que não pode ser `transient` |

No provedor, cadastre `URL_PUBLICA/api/saml/metadados` ou, à mão: identificador `URL_PUBLICA/api/saml`, resposta por POST em `URL_PUBLICA/api/saml/volta`, asserção assinada com SHA-256 e sem cifra. O login começa sempre por aqui, nunca pelo portal do provedor. Exige `CHAVE_SEGREDOS`.

O Entra ID manda o código do grupo, não o nome: use esse código no campo do grupo.

### LDAP

| Variável | Para quê |
| --- | --- |
| `LDAP_URL` | `ldaps://servidor` ou `ldap://servidor` com `LDAP_STARTTLS=1`. Sem criptografia, só nesta máquina |
| `LDAP_CA` | Certificado da autoridade interna. No Docker, ponha o arquivo em `certificados/` e use `/app/certificados/arquivo.pem` |
| `LDAP_BASE` | Onde ficam as pessoas. Exemplo: `ou=pessoas,dc=orgao,dc=gov,dc=br` |
| `LDAP_USUARIO`, `LDAP_SENHA` | Conta só de leitura que procura a pessoa |
| `LDAP_FILTRO` | Padrão: `(|(sAMAccountName={login})(userPrincipalName={login})(uid={login}))` |
| `LDAP_BASE_GRUPOS`, `LDAP_FILTRO_GRUPOS` | Para diretório sem `memberOf`. Filtro padrão: `(|(member={dn})(uniqueMember={dn}))` |
| `LDAP_NOME` | Como a tela chama essa senha. Padrão: `rede` |

Grupo dentro de grupo não é seguido. No Active Directory, isso se resolve com `LDAP_FILTRO_GRUPOS=(member:1.2.840.113556.1.4.1941:={dn})`.

Quem sai do diretório não entra mais, mas a sessão aberta vale até vencer. Para cortar na hora, use SCIM ou desative a pessoa em **Usuários e papéis**.

### Contas pelo provedor (SCIM 2.0)

Com SCIM, o provedor cria, altera e desliga as contas e diz quem está em cada grupo. Quem é desligado perde a sessão e os tokens na hora.

1. Gere o token com `openssl rand -hex 32` e ponha em `SCIM_TOKEN`.
2. No provedor, informe o endereço `URL_PUBLICA/scim/v2` e esse token. Use HTTPS.
3. Escolha no provedor quais pessoas e grupos enviar. Um grupo com o nome de um daqui, ou com o nome informado em **Grupos > Alterar**, é ligado a ele. Os outros são criados sem nenhuma permissão, até alguém ligar um papel a eles.

O que muda quando o SCIM está ligado:

- Só entra por login externo quem o provedor criou. Contas externas que já existiam continuam valendo, então envie todas na primeira sincronização e desative as que sobrarem.
- Para quem veio por SCIM, valem os grupos do SCIM, não os do login.
- No primeiro login, a pessoa é reconhecida quando o identificador do login é igual ao `externalId` ou ao `userName` do SCIM. No SAML valem o NameID, ou `SAML_CAMPO_ID`, e o atributo de login. No LDAP valem o login, o `userPrincipalName` e o identificador fixo. No OpenID Connect vale o `sub`, ou o campo de `OIDC_CAMPO_ID`. Use só campo que a própria pessoa não consiga mudar no provedor.
- Remover no provedor desativa a conta e tira os grupos. Ela não é apagada, para o histórico continuar dizendo quem fez o quê.

Não há operação em lote, ordenação nem grupo dentro de grupo. O filtro aceita `eq`, combinado com `and`. O campo `active` não pode ficar vazio.

### O que foi testado

A cada envio, o GitHub Actions entra por SAML e OpenID Connect em um Keycloak e por LDAPS e StartTLS em um OpenLDAP. O SCIM passa pelo [scim2-tester](https://github.com/python-scim/scim2-tester) no modo estrito, com uma diferença intencional: `active` vazio é recusado. Active Directory, AD FS, Entra ID, Okta e gov.br ainda não foram testados.

## Feeds que buscam em outro servidor

Em **Administração, Feeds de dados**, o tipo escolhe a origem. Os que guardam senha exigem `CHAVE_SEGREDOS`. O botão **Testar** conecta e mostra os primeiros itens sem gravar nada.

| Origem | Como lê | Limites por rodada |
| --- | --- | --- |
| SFTP, FTPS ou FTP | Arquivos CSV ou JSON de uma pasta. Depois de gravar, deixa, move ou apaga | 200 arquivos de até 20 MB |
| Caixa de e-mail (IMAP) | A mensagem ou os anexos. Senha ou OAuth 2.0 por credencial do cliente | 500 mensagens de até 25 MB |
| Banco | Um `SELECT` no PostgreSQL, MySQL, MariaDB, SQL Server ou Oracle | 20 mil linhas |
| JavaScript | O que o seu código buscar | 20 mil itens |

Se sobrar, a leitura continua em seguida. Cada feed roda em um nó por vez.

- **Campo que identifica o registro** é obrigatório. Depois de uma queda, o último lote é lido de novo, e é esse campo que evita a duplicata.
- O que falha é tentado de novo nas rodadas seguintes, até 5 vezes. Depois disso o feed segue em frente e o arquivo fica onde está. O motivo aparece em **Últimas execuções**.
- **SFTP:** na primeira vez, **Testar** mostra a impressão digital do servidor. Confirme com quem cuida dele e cole no feed.
- **E-mail:** os campos são `id`, `de`, `de_nome`, `para`, `cc`, `assunto`, `data`, `texto`, `anexos` e `autenticacao`. Use `id` como identificador.
- **Banco:** crie uma conta que só lê. No MySQL com TLS, informe o servidor pelo nome, não pelo IP. Para trazer só o que mudou:

```sql
SELECT id, titulo, alterado_em FROM chamados WHERE alterado_em >= :ultimo ORDER BY alterado_em
```

Aqui a coluna de controle é `alterado_em`. Prefira `>=`: com `>`, uma linha gravada no mesmo instante da última pode ficar de fora.

A cada envio, o GitHub Actions lê de um OpenSSH, um vsftpd, um Dovecot, um PostgreSQL, um MySQL, um SQL Server e um Oracle. Ainda não foram testados: Microsoft 365, Gmail, MariaDB, Oracle com TLS e servidores FTP do Windows.

### Feed em JavaScript

Para API que pagina, assina ou responde em um formato que os outros tipos não leem. O código devolve uma lista de objetos:

```js
const r = await http('https://api.exemplo.org/alertas?desde=' + (estado.desde || '2026-01-01'), {
  cabecalhos: { Authorization: 'Bearer {{segredo}}' },
});
if (!r.ok) throw new Error('A API respondeu ' + r.status);

const lista = r.json().itens;
if (lista.length) estado.desde = lista.at(-1).data;
return lista;
```

| No código | O que é |
| --- | --- |
| `http(url, { metodo, cabecalhos, corpo })` | Pedido GET, POST, PUT ou PATCH. Devolve `status`, `ok`, `cabecalhos`, `texto` e `json()` |
| `{{segredo}}` e `{{basic:usuario}}` | A senha guardada, em cabeçalho ou corpo. O código não consegue ler o valor |
| `estado` | O que você guardar aqui volta na próxima rodada. Só é salvo depois que tudo foi gravado, e zera se o feed mudar |
| `parametros` | Os valores preenchidos na tela, sempre como texto |
| `csv(texto)` e `log(...)` | Lê CSV. Escreve no resultado do teste e em **Últimas execuções** |
| `return { itens, mais: true }` | Grava esta parte e roda de novo em seguida |

Limites por rodada: 20 segundos de processamento, 4 minutos ao todo, 128 MB de memória, 200 pedidos, 20 MB por resposta e 20 mil itens. Não há `import`, `fetch`, `setTimeout` nem acesso a arquivos.

## Mapas

Em **Filtros e gráficos**, escolha **Mostrar como: Mapa**.

- **Por área:** agrupe por um campo com o nome ou a sigla do país ou do estado. Vale também campo de registro ligado, como Instalação: UF. O que não for reconhecido aparece embaixo do mapa, em "Fora do mapa".
- **Por ponto:** sem agrupar, escolha os campos de latitude e longitude, em graus decimais. Mostra até 1.000 registros por vez.

Quem já tinha o sistema instalado cria os campos Latitude e Longitude no construtor e monta os relatórios por esta tela. Instalação nova já vem com três mapas.

Países: Natural Earth, domínio público, com as fronteiras no ponto de vista do Brasil. Estados: malha territorial do IBGE. Para refazer os desenhos, veja `implantacao/gerar-mapas.mjs`.

## Mala direta em Word

1. Em **Administração > Modelos do Word**, baixe o exemplo pronto da aplicação.
2. Mude no Word como quiser e envie o arquivo DOCX.
3. O botão **Word** aparece no registro, na busca e nos registros marcados.

| Escreva no modelo | O que sai |
| --- | --- |
| `[Prioridade]` | O valor do campo |
| `[Instalação: Cidade]` | O campo do registro ligado |
| `[Tarefas de resposta: Nome]` em uma linha de tabela | Uma linha para cada registro ligado |
| `[Hoje]` e `[Gerado por]` | A data e a pessoa que gerou |

Nome que não existe na aplicação fica como está no documento, e a tela de modelos avisa quais são. Vários registros saem em um arquivo só ou em ZIP, até 300 por vez. Se o cabeçalho ou o rodapé tem campo do registro, use ZIP.

Para outra pessoa cuidar dos modelos sem ser administradora, marque **Modelos do Word** no papel dela.

O resultado foi conferido no LibreOffice. No Microsoft Word, ainda não.

## Backup

Está tudo no banco, inclusive os anexos.

```sh
docker compose exec -T banco pg_dump -U panthera -Fc panthera > panthera.dump
```

Para restaurar, com a aplicação parada:

```sh
docker compose stop app
docker compose exec -T banco pg_restore -U panthera -d panthera --clean --if-exists < panthera.dump
docker compose start app
```

Guarde a `CHAVE_SEGREDOS` separada do backup. Teste a restauração em outro lugar antes de precisar dela.

## Atualizar

Faça o backup, baixe a versão nova e rode `docker compose up -d --build --wait`. As migrações rodam sozinhas, um nó por vez.

## Acompanhar

| Endereço | Diz |
| --- | --- |
| `/saude/vivo` | O processo responde |
| `/saude/pronto` | O nó alcança o banco e pode receber gente |
| `/metricas` | Formato Prometheus: pedidos, duração, fila, conexões e memória |

Vale alertar para `panthera_fila{estado="morta"}` acima de zero, `panthera_fila_atraso_segundos` acima de 60 e `panthera_recusados_total` subindo. O log sai em JSON, uma linha por evento, sem senha, token nem conteúdo de registro.

## Medir na sua máquina

`npm run carga -- 100000 20 200` (registros, segundos, pessoas) sobe três nós e um banco temporário, mede e apaga tudo.
