# Desempenho da listagem de convites emitidos

A medição usou PostgreSQL 17 local com 240.000 convites sintéticos, 120.000 por organização, e três propriedades por convite. A organização consultada tinha 500 contas destinatárias e os quatro estados. A conexão usou um login membro de `buffs_api`, sem leitura direta das tabelas de convite, com identidade de administrador apenas da organização selecionada.

O tempo é a mediana de cinco execuções, após uma execução de aquecimento, com `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)` e JIT desativado. A medição inclui o trabalho da função PostgreSQL, sem transporte HTTP ou serialização da resposta. Para comparar os mesmos resultados, a referência dos cenários paginados aplicou os filtros, a posição do cursor e o limite sobre a função de listagem anterior. A versão nova usou a consulta executada pelo repositório. As páginas pediram 50 itens, ou 15 no filtro combinado.

| Consulta | Antes (ms) | Depois (ms) | Blocos compartilhados antes | Blocos compartilhados depois |
| --- | ---: | ---: | ---: | ---: |
| Array completo, sem parâmetros | 981,729 | 954,982 | 12.246 | 12.246 |
| Primeira página, sem filtros | 1.025,449 | 1,646 | 12.228 | 586 |
| Próxima página, sem filtros | 1.051,532 | 1,737 | 12.228 | 593 |
| Estado pendente | 1.042,914 | 1,634 | 12.228 | 795 |
| Estado expirado | 1.051,933 | 1,568 | 12.228 | 588 |
| Estado pendente em período sem resultados | 990,364 | 0,497 | 12.228 | 38 |
| Conta destinatária | 1.034,187 | 1,718 | 12.228 | 635 |
| Período de emissão | 1.031,171 | 1,425 | 12.228 | 586 |
| Estado, conta e período | 1.035,435 | 0,860 | 12.228 | 222 |
| Estado, conta e período, próxima página | 1.037,075 | 0,998 | 12.228 | 232 |

As nove consultas paginadas devolveram os mesmos IDs na mesma ordem. A versão paginada deixou de usar blocos temporários nos cenários medidos. A consulta sem parâmetros mantém o caminho original para retornar o array completo.

A migração `0022` valida o administrador e o cursor na organização ativa, seleciona a página e agrega as propriedades desses convites. Para detectar uma página seguinte, a consulta pede um item a mais que o limite. O índice por organização, conta, data e ID reduziu os acessos a blocos compartilhados na consulta por conta de 1.313 para 635 e, no filtro combinado, de 521 para 222 em comparação com a primeira versão paginada. O índice ocupou 18 MB na carga de teste.

`npm run test:multitenancy` valida o contrato legado, os quatro estados, os filtros combinados, o desempate de emissão com precisão de microssegundos, a entrada de convites mais novos entre páginas e a rejeição de cursores fora do filtro ou da organização. O teste também chama diretamente a função PostgreSQL com o papel da API para verificar o bloqueio de membros sem cargo administrativo e de requisições sem organização ativa.
