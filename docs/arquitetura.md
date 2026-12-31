# Arquitetura

```mermaid
flowchart LR
  P[Pessoas] --> X[Proxy com TLS]
  S[SIEM e integrações] --> X
  X --> A1[Nó 1]
  X --> A2[Nó 2]
  X --> An[Nó N]
  A1 --> B[(PostgreSQL)]
  A2 --> B
  An --> B
```

Cada nó é o mesmo processo Node.js, com a API, a tela e os trabalhadores da fila. **Nenhum nó guarda estado:** sessão, fila, anexo e configuração ficam no PostgreSQL. Para crescer, acrescente nós. Se um cair, os outros seguem.

| Pasta | O que tem |
| --- | --- |
| `motor/` | Regras: metadados, permissão, fórmula, workflow, busca, feeds. Não conhece HTTP. |
| `motor/comum/` | Condições e eventos. O mesmo arquivo roda na tela e no servidor. |
| `servidor/` | HTTP, acesso, banco, migrações, fila e e-mail. |
| `conteudo/` | As 39 aplicações, papéis, painéis e relatórios de fábrica. É só dado. |
| `publico/` | A tela, em JavaScript puro, sem etapa de compilação. |

## Decisões

**Tudo é metadado.** Uma aplicação é um JSON com campos, layout, eventos e workflow. Os registros de todas ficam na mesma tabela, com os valores em `jsonb`. Criar aplicação ou campo não altera o esquema do banco.

**O servidor decide.** A tela esconde e exige campos para ajudar, mas o servidor reaplica as mesmas regras. Permissão entra no SQL da busca, e não depois dela, para que totais e gráficos também respeitem o que a pessoa pode ver.

**Uma gravação é uma transação.** Registro, ligações, histórico, workflow, avisos e recálculo dos vizinhos valem juntos ou não valem. Impasse e conflito são repetidos pelo servidor.

**Quem edita depois recebe um aviso.** Cada registro tem versão. Se alguém salvou antes, a resposta é 409 e nada é sobrescrito.

**A fila mora no banco.** Os nós pegam tarefas com `FOR UPDATE SKIP LOCKED`. A trava vence em 10 minutos: se o nó cair no meio, outro assume. Depois de 8 tentativas, a tarefa para e aparece em Administração, Saúde.

**Alerta é aceito antes de ser processado.** A ingestão grava na fila e responde 202. Reenviar o mesmo alerta atualiza em vez de duplicar.

**A numeração não trava.** O código (INC-1, INC-2…) vem de uma sequência. Uma gravação desfeita pode pular um número.

**Acima do limite, recusa rápido.** Cada nó tem teto de pedidos em curso e responde 503 em vez de derrubar o banco para todos.

## Limites conhecidos

- O PostgreSQL é o ponto único. Alta disponibilidade do banco (réplica e troca automática) é da sua infraestrutura.
- Anexos ficam no banco, com teto de 25 MB cada. Muitos anexos grandes aumentam o backup.
- Uma organização por instalação.
- Gráfico sobre todo o histórico lê todas as linhas do período: é a consulta mais cara.
