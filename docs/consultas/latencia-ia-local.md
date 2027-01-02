# Latência da API e do job das 4h com a IA indisponível

A medição usa o mesmo ambiente da regressão local das issues #62 e #63. O NestJS, o FastAPI e o PostgREST usam dados fictícios no PostgreSQL 17 descartável. A API opera com RLS e o papel restrito. Um servidor em loopback encaminha as chamadas ao FastAPI no cenário normal, mantém as conexões sem responder no cenário lento e retorna HTTP 503 imediatamente no cenário indisponível.

Foram medidos três lotes de cinco consultas em paralelo e uma execução do job por cenário. O job visita sete propriedades ativas. O cenário normal usa a fotografia já carregada pelo FastAPI durante a regressão. Os dados medem latência local e comportamento no prazo, sem estimar capacidade de produção.

## Repetir a medição

Com as dependências Python já instaladas, rode na raiz da API.

```bash
BUFFS_BENCH_IA=1 BUFFS_IA_PYTHON="$PWD/../buffs-ia/.venv/bin/python" npm run test:multitenancy
```

As linhas `BENCH IA CONSULTAS` e `BENCH IA JOB` incluem tempos, chamadas remotas e cálculos locais. O comando também executa as regressões de isolamento, leitura por conta e deduplicação.

## Ajustes

- Os níveis de produção têm até 2 s de espera HTTP. Ao atingir o prazo, ordenhas, resumo, dashboard e sincronização continuam com os dados locais e os campos de nível nulos.
- A previsão tem até 4 s de espera HTTP. Se a IA não responder, a API retorna 503.
- O job preserva o prazo de 8 s por tentativa remota. Após duas falhas de disponibilidade na mesma execução, usa o cálculo local nas propriedades restantes. Cada nova execução começa com seu próprio contador. A verificação manual e as recusas de autorização não alteram esse contador.
- A contagem máxima limita a espera remota em um apagão prolongado. O tempo de leitura, cálculo e gravação no banco se soma aos prazos HTTP.

## Resultado local

Linha de base em `17a9a8a`. Tempos em milissegundos. Cada célula mostra a mediana das três amostras da rota.

| Consulta | Normal antes → depois | Sem resposta antes → depois | HTTP 503 imediato antes → depois |
| --- | ---: | ---: | ---: |
| Fêmeas em lactação | 144 → 113 | 8.059 → 2.069 | 100 → 104 |
| Resumo da búfala | 259 → 255 | 8.126 → 2.135 | 184 → 179 |
| Dashboard de lactação | 685 → 600 | 8.483 → 2.541 | 530 → 604 |
| Sincronização do dashboard | 737 → 600 | 8.470 → 2.499 | 553 → 610 |
| Previsão de ciclo | 749 → 600 | 8.483 → 4.038 | 566 → 610 |

Em cada cenário foram feitas 15 chamadas remotas nas consultas. Com HTTP 503 imediato, as medianas das consultas variaram nos dois sentidos entre as rodadas.

| Job das 4h | Duração antes → depois | Chamadas à IA antes → depois | Cálculos locais antes → depois |
| --- | ---: | ---: | ---: |
| Normal | 413 → 439 ms | 7 → 7 | 0 → 0 |
| Sem resposta | 56.180 → 16.063 ms | 7 → 2 | 7 → 7 |
| HTTP 503 imediato | 115 → 49 ms | 7 → 2 | 7 → 7 |

Sem resposta, o job ficou cerca de 71% mais rápido. As sete propriedades passaram pelo cálculo local nos dois cenários de falha. A regressão PostgreSQL executou 42 testes e auditou o RLS nas duas versões. A suíte focada da versão ajustada também aprovou 55 testes, incluindo a reinicialização do contador por execução, a consulta manual e a recusa de autorização.
