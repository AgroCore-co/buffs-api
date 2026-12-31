# Desempenho da auditoria por organização

O PostgreSQL 17 local recebeu 1.000.000 de eventos sintéticos, com 500.000 por organização. A carga combinou eventos com propriedade direta e convites com três propriedades no JSON. A consulta observada foi a do repositório usado por `GET /organizacoes/auditoria`, com um login membro de `buffs_api`, RLS ativo e contexto de administrador em uma das organizações.

Os tempos são medianas da execução do SELECT da página no PostgreSQL, obtidas com `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)` e JIT desativado. A medição exclui o transporte HTTP, a consulta de autorização e a consulta de validação do cursor. Cada caso teve uma execução de aquecimento e sete medições, ou três nos casos com filtro de propriedade. A projeção passou por `VACUUM ANALYZE` após o preenchimento. As páginas pediram 50 eventos, ou 5 nos casos com filtros combinados.

| Consulta | Antes (ms) | Depois (ms) | Blocos antes | Blocos depois |
| --- | ---: | ---: | ---: | ---: |
| Sem filtros | 2,313 | 0,267 | 108 | 8 |
| Sem filtros, próxima página | 1,191 | 0,330 | 108 | 8 |
| Período | 1,136 | 0,270 | 108 | 8 |
| Tipo | 1,166 | 0,189 | 117 | 17 |
| Conta | 110,089 | 0,144 | 24.986 | 56 |
| Propriedade | 7.424,407 | 0,664 | 1.023.000 | 213 |
| Propriedade, próxima página | 9.945,431 | 0,620 | 1.018.918 | 214 |
| Período, tipo, conta e propriedade | 97,579 | 0,985 | 19.352 | 829 |
| Filtros combinados, próxima página | 29,054 | 1,610 | 9.399 | 923 |

Os blocos incluem acertos e leituras nos buffers compartilhados, contando acessos repetidos. Os nove cenários devolveram os mesmos IDs na mesma ordem antes e depois. A validação do cursor na segunda página com filtro de propriedade levou 0,417 ms após a migração.

## Mudanças na migração 0021

- O RLS continua exigindo a organização ativa e o cargo de administrador. O PostgreSQL verifica o cargo uma vez por consulta, por política aplicada, por meio de um `InitPlan`. Isoladamente, essa mudança reduziu o filtro por propriedade de 7,42 s para 152 ms.
- O índice composto por organização, conta, data e ID aproveita a ordem da paginação para localizar os eventos da conta afetada.
- A projeção `auditoriapropriedade` indexa a propriedade direta e as propriedades registradas no JSON dos convites. A busca por propriedade passou a percorrer 51 entradas ordenadas no cenário medido, incluindo uma para indicar a próxima página. A tentativa com índices separados na propriedade direta e no JSON levou 238 ms após a otimização da política, com varredura dos documentos no plano.
- A migração preenche a projeção a partir do histórico existente e bloqueia gravações nesse histórico durante o preenchimento. Novos eventos alimentam a projeção na mesma transação, com uma entrada por evento e propriedade. O papel da API tem apenas leitura sob RLS nas duas tabelas. A carga de teste produziu 1,8 milhão de entradas na projeção, ocupando 433 MB com seus índices. O índice por conta ocupou outros 74 MB.

`npm run test:multitenancy` valida o preenchimento sem duplicatas, as políticas e os privilégios, os filtros combinados, o isolamento SQL e HTTP e a estabilidade do cursor diante de novas gravações. A rota preserva os formatos de resposta para `page`/`limit` e cursor.
