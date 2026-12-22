# Importação e exportação de búfalos

`POST /propriedades/:propriedadeId/data-ingestion/bufalos` recebe `file` multipart XLSX. `GET /propriedades/:propriedadeId/data-ingestion/bufalos/export` devolve XLSX. Ambos exigem acesso à propriedade e processam dados na API; os fluxos ETL existentes permanecem disponíveis.

A primeira aba usa os nomes de campos do cadastro como cabeçalhos. `nome`, `brinco` e `sexo` são obrigatórios; sexo é `M` ou `F`. A exportação fornece todos os cabeçalhos aceitos, inclusive quando não há búfalos. Valores de `status` são `true` ou `false`; identificadores de grupo, pais e material genético devem pertencer à propriedade. Datas usam valores Excel ou ISO. A propriedade vem da rota, não da planilha.

A importação valida as linhas individualmente, cria as válidas e retorna contagens e erros com número da linha. Brincos são comparados sem distinção de maiúsculas ou espaços nas extremidades e duplicatas são rejeitadas. O erro identifica a linha, o brinco e a quantidade de ocorrências somadas entre a planilha e os cadastros existentes, incluindo linhas inválidas; a contagem não representa necessariamente animais importados. Animais exportados sem brinco precisam recebê-lo antes da importação. Reimportar animais já cadastrados resulta em duplicatas, não atualizações.
