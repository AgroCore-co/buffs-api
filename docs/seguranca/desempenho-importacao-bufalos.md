# Desempenho da importação XLSX de búfalos

Medição da rota HTTP de importação em PostgreSQL 17 local e descartável, com RLS ativo e um login membro de `buffs_api`. A base fictícia tinha 50 mil animais cadastrados na propriedade medida e uma segunda propriedade em outra organização. As planilhas usaram brincos distintos, um grupo da propriedade, data de nascimento, sexo e status. Cada processo verificou que uma importação entre organizações retorna `403` e aqueceu a API com uma planilha de cinco linhas.

Cada valor é a mediana de três execuções em processos separados, com os mesmos arquivos e o mesmo cenário. Os comandos incluem as transações e o ajuste do escopo PostgreSQL da requisição. A memória é o pico de RSS do processo Node.

| Linhas | Tempo antes → depois | Comandos PostgreSQL antes → depois | Pico de RSS antes → depois |
| --- | ---: | ---: | ---: |
| 500 | 16,42 s → 0,63 s | 12.021 → 55 | 270 → 272 MiB |
| 1.000 | 34,85 s → 0,92 s | 24.021 → 89 | 278 → 274 MiB |

Na planilha de mil linhas, a leitura e análise do XLSX levaram 101 ms antes e 105 ms depois. O tempo anterior estava concentrado na verificação de acesso, na consulta de grupos e na gravação repetidas a cada linha. O pico de memória ficou na mesma faixa, com a leitura do XLSX integral preservada.

A rota grava até 250 linhas por lote, valida o acesso e os grupos da propriedade no lote e reutiliza o cálculo de maturidade. Quando o banco rejeita um lote, o processamento individual permite gravar as linhas válidas e identificar a linha que falhou. As linhas com vínculos genealógicos seguem o fluxo individual que já realiza essas verificações.

O índice único de brinco ativo por propriedade decide disputas entre gravações. O teste HTTP sincroniza duas importações depois da leitura dos brincos existentes e antes da gravação. Há um único cadastro e o outro envio recebe, em `errors`, o brinco e o número da linha original. O mesmo brinco continua permitido em outra propriedade.

`npm run test:multitenancy` valida a importação e a exportação por propriedade, incluindo grupos externos, erros por linha e concorrência.
