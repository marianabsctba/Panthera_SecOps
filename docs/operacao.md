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
| `CHAVE_SEGREDOS` | Cifra as chaves do segundo fator. Ao menos 32 caracteres. **Se perder, todos refazem o segundo fator** | |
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
