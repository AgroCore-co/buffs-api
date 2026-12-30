# Desempenho da sincronização e da listagem do rebanho

Medição local em PostgreSQL 17 descartável, com 100 mil búfalos e 100 mil alertas distribuídos por 20 propriedades de 10 organizações. Cada propriedade tinha 5 mil animais. A organização selecionada tinha acesso a duas propriedades. O login de medição era membro de `buffs_api`, com RLS ativo em `bufalo` e `alertas`.

As consultas foram capturadas dos repositórios Drizzle e executadas com os mesmos parâmetros e a mesma base antes e depois. Usei `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF, FORMAT JSON)`, com JIT desativado, uma execução de aquecimento e sete amostras. Os tempos abaixo são medianas de execução no PostgreSQL. A contagem de blocos inclui acessos ao buffer e leituras.

| Consulta | Antes | Depois | Blocos antes → depois |
| --- | ---: | ---: | ---: |
| Sincronização incremental de búfalos, 23 linhas | 10,47 ms | 4,28 ms | 169 → 24 |
| Sincronização incremental de alertas, 23 linhas | 30,46 ms | 6,47 ms | 2.118 → 241 |
| Primeira página de uma propriedade, 20 animais | 822,97 ms | 5,02 ms | 13.897 → 26 |
| Primeira página da organização, 20 animais | 1.563,11 ms | 16,04 ms | 25.576 → 335 |
| Contagem de uma propriedade, 3.892 animais | 729,38 ms | 4,49 ms | 11.775 → 45 |
| Contagem da organização, 7.784 animais | 1.417,56 ms | 9,05 ms | 23.541 → 71 |

A migração [0015](../../drizzle/0015_desempenho-rebanho-sincronizacao.sql) adiciona índices por propriedade e cursor. Esses índices incluem as exclusões lógicas que precisam aparecer na sincronização. A listagem usa um índice parcial para registros sem exclusão lógica. As duas políticas RLS passam a resolver o conjunto de propriedades autorizadas de uma vez, usando a função de acesso existente. O `WITH CHECK` de cada política continua aplicando a regra de escrita.

Quando o escopo inclui mais de uma propriedade, a listagem ordena e pagina os IDs dentro da mesma consulta e carrega os relacionamentos apenas dos animais da página. A regressão HTTP verifica a ordem, o total, o isolamento da organização ativa e o retorno de uma exclusão exatamente no limite inclusivo do cursor.

Execute `npm run test:multitenancy` para aplicar a `0015` no cenário descartável, auditar as permissões e validar o isolamento.
