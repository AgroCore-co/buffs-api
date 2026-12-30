# Desempenho da exportação XLSX de búfalos

Medição da rota HTTP de exportação em PostgreSQL 17 descartável, com um login membro de `buffs_api` e RLS ativo. A propriedade medida tinha 50 mil búfalos exportáveis e 500 registros excluídos. Uma propriedade de outra organização tinha 3 mil búfalos. A carga tinha grupos e referências genealógicas na propriedade.

As medianas abaixo vêm de três processos independentes por versão, com a mesma base e a mesma autenticação local. Cada processo verificou uma resposta proibida entre organizações e aqueceu o servidor com o download de 3 mil animais. O cliente consumiu o corpo sem manter o XLSX em memória. O pico de RSS mede a memória residente do processo Node durante o cenário.

| Métrica | Antes | Depois |
| --- | ---: | ---: |
| Tempo até o primeiro byte | 6,13 s | 3,44 s |
| Tempo até concluir o download | 6,29 s | 3,45 s |
| Pico de RSS | 1.337 MiB | 303 MiB |
| Tamanho do XLSX | 2,32 MiB | 2,98 MiB |

A versão anterior mantinha a consulta inteira, as linhas da planilha e o arquivo comprimido em memória. A exportação agora pagina por ID em lotes de mil animais, valida as referências de cada página e grava as linhas à medida que são produzidas. Uma transação de leitura mantém a mesma visão dos dados durante a geração e termina antes da transferência. O XLSX é gerado em um arquivo temporário privado, com envio por fluxo e remoção ao término da requisição. A gravação usa textos na própria célula, o que contribui para o arquivo maior e evita manter uma tabela global de textos durante a geração.

`npm run test:multitenancy` verifica a autorização da rota, os cabeçalhos e o conteúdo de duas exportações concorrentes. A regressão verifica todos os registros através da passagem de página e a exclusão lógica. A suíte de sincronização com PostgreSQL verifica que referências legadas de outra propriedade saem vazias no arquivo. Uma requisição interrompida durante a geração também confirmou a remoção do temporário e o sucesso do download seguinte.
