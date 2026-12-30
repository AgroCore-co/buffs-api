# Desempenho dos jobs de alertas e maturidade com RLS

Medição em PostgreSQL 17 descartável com 100 mil búfalos, 100 mil alertas de histórico e 97.300 eventos sanitários fictícios. O agendamento processou duas propriedades ativas de organizações distintas. As outras 18 propriedades do cenário tinham exclusão lógica. Os agendadores reais rodaram com um login membro de `buffs_api`, com RLS ativo.

Os tempos são medianas de três execuções de cada versão sobre a mesma carga. A medição inclui os comandos de escopo, transação e locks emitidos pelo processo. A primeira execução de alertas gravou 240 retornos. A reexecução preservou os 240 alertas existentes. O job de maturidade atualizou 7.784 animais por execução.

| Job | Antes | Depois | Comandos PostgreSQL antes → depois |
| --- | ---: | ---: | ---: |
| Retornos sanitários, primeira execução | 12.999 ms | 587 ms | 3.381 → 61 |
| Retornos sanitários, reexecução | 7.261 ms | 85 ms | 1.941 → 13 |
| Maturidade | 1.249 ms | 838 ms | 77 → 77 |

O job de retornos usava a lista inteira de IDs do rebanho e consultava o animal e seus alertas a cada evento. Agora ele busca somente os candidatos da propriedade e do período, com os dados necessários para o alerta. A paginação usa data de retorno e ID do evento, inclusive quando muitos retornos têm a mesma data. A gravação agrupa candidatos e confere os pendentes dentro de uma transação com lock por propriedade, compartilhado com a verificação manual. Os outros agendamentos de alertas ficaram fora da medição.

Na maturidade, a paginação já usava o ID do animal. O custo observado estava principalmente nas atualizações. A política passou a resolver as propriedades permitidas uma vez para a validação da escrita em lote, usando a regra de autorização existente. O `UPDATE` retorna somente o identificador usado para contar as gravações. O índice de paginação testado ainda deixou ordenação no plano e ficou fora da migração após a comparação.

Execute `npm run test:multitenancy` para aplicar a [migração 0016](../../drizzle/0016_desempenho-jobs-alertas-maturidade.sql) e validar os casos de regressão. A suíte atravessa páginas de 100 retornos com a mesma data e de mil animais. Também verifica o bloqueio entre propriedades, a exclusão de propriedades removidas, a reexecução do job e a criação de um único alerta pendente quando duas execuções concorrem.
