<p align="center"><img src="publico/img/icone.png" width="96" alt="Panthera"></p>
<h1 align="center">Panthera SecOps</h1>
<p align="center">Plataforma aberta de operações de segurança: do alerta ao encerramento do incidente, com SLA, workflow e construtor de aplicações.</p>

![Painel da gerência do SOC](docs/imagens/01-gerencia.png)

## O que faz

- **Junta alertas em incidentes.** Recebe do SIEM, agrupa o que é do mesmo caso e não duplica o que chega repetido.
- **Conduz o atendimento.** N1, N2, perícia, remediação e fechamento, cada etapa com os botões de quem pode agir.
- **Copia o procedimento certo.** Ao classificar a ameaça, as tarefas da biblioteca entram no incidente.
- **Cobra o prazo.** SLA por prioridade e tempo gasto em cada etapa.
- **Trata violação de dados.** Avaliação de risco, tarefas por área e prazo de comunicação à ANPD.
- **Se adapta.** Campos, telas, regras, workflow, papéis, relatórios e painéis mudam pela tela, sem código.

São 39 aplicações prontas. A [matriz de cobertura](docs/cobertura.md) mostra o que tem, o que tem em parte e o que falta.

| | |
| --- | --- |
| ![Incidente](docs/imagens/04-incidente.png) | ![Workflow](docs/imagens/05-workflow.png) |
| ![Violações](docs/imagens/06-violacoes.png) | ![Construtor](docs/imagens/07-construtor.png) |
| ![Mapas](docs/imagens/10-mapas.png) | ![Modelos do Word](docs/imagens/11-word.png) |

## Experimentar

Precisa do Node.js 24. O PostgreSQL de teste vem junto.

```sh
npm install
npm run demo
```

Abra http://localhost:8150. Os logins e a senha aparecem no terminal. Todos os dados são fictícios.

## Usar de verdade

```sh
cp .env.exemplo .env     # preencha os segredos
docker compose up -d --build --wait
```

Sobe o proxy, dois nós da aplicação e o PostgreSQL. TLS, backup, atualização, métricas e variáveis estão em [Operação](docs/operacao.md).

## Escala

Os nós não guardam estado, então dá para acrescentar outros e perder um sem parar. Medição com 100 mil incidentes no banco e 200 pessoas ao mesmo tempo, por 20 segundos:

| | Mediana | p95 |
| --- | --- | --- |
| Abrir um registro | 143 ms | 446 ms |
| Listar os abertos | 260 ms | 578 ms |
| Criar incidente | 282 ms | 801 ms |
| Gráfico de 90 dias | 539 ms | 1.137 ms |

Foram 267 pedidos por segundo e nenhum erro. Uma rajada de 6.000 alertas foi aceita em 0,1 s e processada em 6 s. Três nós, o banco e o gerador de carga dividiam um único PC com Windows: serve para comparar versões, e não como promessa para o seu servidor. Repita com `npm run carga`.

## Documentação

- [Arquitetura](docs/arquitetura.md)
- [Operação](docs/operacao.md)
- [Segurança](docs/seguranca.md)
- [Cobertura funcional](docs/cobertura.md)

## Desenvolver

`npm run teste` roda os testes sobre PostgreSQL real: regras, permissões, acesso, API, dois nós em disputa e queda de conexão.

## Licença

[MIT](LICENSE).

<p align="center">Be Safe Academy | Powered by <b>Mariana BS</b></p>
