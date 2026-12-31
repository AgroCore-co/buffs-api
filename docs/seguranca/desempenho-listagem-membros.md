# Desempenho da listagem de membros

A carga sintética no PostgreSQL 17 local teve 200.002 vínculos de membros, 567.852 vínculos por propriedade e 2.000 propriedades, distribuídos entre duas organizações. A organização consultada tinha 100.001 membros. O login era membro de `buffs_api`, com RLS ativo e contexto de administrador na organização consultada.

Os tempos são medianas de cinco execuções após aquecimento, medidas com `EXPLAIN (ANALYZE, BUFFERS, TIMING OFF)` e JIT desativado. A medição inclui a função PostgreSQL chamada pelo repositório e exclui o transporte HTTP e a serialização da resposta. Para comparar o mesmo resultado, a referência paginada aplicou filtros, posição do cursor e limite sobre a listagem anterior. As páginas pediram 50 membros, ou 15 nos cenários com filtros combinados.

| Consulta | Antes (ms) | Depois (ms) | Blocos compartilhados antes | Blocos compartilhados depois |
| --- | ---: | ---: | ---: | ---: |
| Array completo, sem parâmetros | 818,583 | 845,833 | 8.133 | 7.539 |
| Primeira página, sem filtros | 852,744 | 3,035 | 8.130 | 812 |
| Próxima página, sem filtros | 863,020 | 3,045 | 8.130 | 814 |
| Propriedade | 1.040,056 | 2,981 | 8.130 | 992 |
| Cargo na organização `ADMIN` | 854,558 | 4,050 | 8.130 | 760 |
| Cargo na propriedade `VETERINARIO` | 962,458 | 16,901 | 8.130 | 4.315 |
| Titularidade `PROPRIETARIO` | 950,157 | 4,371 | 8.130 | 983 |
| Propriedade e cargos | 968,322 | 1,910 | 8.130 | 307 |
| Propriedade e cargos, próxima página | 946,288 | 2,908 | 8.130 | 319 |

Os oito cenários paginados devolveram os mesmos membros, na mesma ordem, com os mesmos vínculos e cargos. A listagem paginada dispensou blocos temporários nos cenários medidos. O array completo continua usando a função anterior.

A migração `0023` seleciona a página por ID de usuário e agrega as propriedades apenas dos membros selecionados. O limite interno inclui um item a mais para indicar a próxima página. Os filtros por propriedade e titularidade localizam os candidatos pelo vínculo. Os demais cargos locais são verificados no percurso ordenado dos membros. O plano inicial da página repetia varreduras dos vínculos por membro. A comparação direta pelo ID passou a usar o índice já existente por organização e membro. Os novos índices por titular ativo, cargo organizacional e vínculo por fazenda ocuparam 40 kB, 11 MB e 45 MB na carga de teste.

`npm run test:multitenancy` verifica a compatibilidade do array legado, a ordenação entre páginas, a correspondência de propriedade e cargo no mesmo vínculo, a exclusão de propriedades removidas, a rejeição de cursores fora do escopo e a atualização dos filtros após mudança de cargo e revogação com o mesmo token.
