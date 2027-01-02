# Validação final da fase 2

A auditoria rodou em PostgreSQL 17 descartável, com as migrações de autorização e isolamento de `0004` a `0014`. O cenário HTTP usou o backend NestJS, um login PostgreSQL próprio com herança de `buffs_api` e Supabase Auth simulado. A validação se limita ao backend e ao banco locais.

## RLS e permissões efetivas

As 25 tabelas do cenário original tinham RLS ativo para o login da API. São 23 tabelas com acesso condicionado ao escopo, um catálogo global e uma tabela legada bloqueada. A migração `0017` acrescentou duas tabelas internas com acesso apenas pelas funções de convite.

| Escopo | Tabelas | Permissões verificadas |
| --- | --- | --- |
| Rebanho e manejo | `bufalo`, `grupo`, `lote`, `movlote` | Leitura, inserção e atualização no escopo |
| Reprodução e saúde | `dadosreproducao`, `materialgenetico`, `dadossanitarios`, `medicacoes`, `dadoszootecnicos` | Leitura, inserção e atualização no escopo. A zootecnia deriva o escopo do animal |
| Leite e alimentação | `ciclolactacao`, `dadoslactacao`, `estoqueleite`, `coleta`, `industria`, `alimentacaodef`, `alimregistro` | Leitura, inserção e atualização no escopo |
| Alertas | `alertas` | Leitura e gravação na propriedade autorizada, inclusive nos jobs |
| Cadastro | `propriedade`, `endereco`, `usuario` | Leitura e inserção autorizadas. Atualização limitada às colunas previstas |
| Organizações | `organizacao`, `usuarioorganizacao`, `usuariopropriedade` | Leitura de organizações e criação por função reservada. Exclusão física limitada aos vínculos autorizados. O `UPDATE` de `usuarioorganizacao` permite locks e a política bloqueia gravações |
| Catálogo global | `raca` | Leitura e manutenção do catálogo pelo papel da API. Nas rotas, o catálogo requer autenticação e dispensa seleção de organização |
| ETL legado | `etl_jobs` | Ausência de privilégios de tabela e coluna. A política restritiva continua negando acesso após concessão simulada |

O login da API se conecta sem `BYPASSRLS`, sem acesso a papéis administrativos, sem propriedade das tabelas e sem permissão para conceder privilégios sobre elas. `PUBLIC`, `anon`, `authenticated` e `authenticator` ficaram sem privilégios efetivos nas tabelas auditadas. As 14 funções `SECURITY DEFINER` têm caminho de busca fixo e execução restrita ao papel da API entre os papéis de execução avaliados. As contas administrativas de migração e o papel privilegiado do Supabase permanecem fora do runtime da API.

A auditoria verifica o inventário, os comandos das políticas, os privilégios efetivos por tabela e coluna e o comportamento do login sem contexto. Os cenários SQL confirmam a rejeição de uma permissão de coluna herdada e de uma política restritiva ausente.

## Fluxo pela API

O teste cria duas contas proprietárias, dois endereços e duas propriedades em organizações distintas. Confirma que uma conta não consulta, cria, altera nem exclui alertas da outra. Um funcionário de teste com vínculo nos dois lados alterna a organização em requisições concorrentes e recebe apenas os registros do escopo escolhido. A revogação bloqueia o acesso na requisição seguinte, com o mesmo token, e preserva o outro vínculo. A sincronização entrega o marcador de exclusão somente no escopo autorizado.

O segundo vínculo do funcionário é criado por convite e aceite pela API. A regressão verifica a disputa pelo mesmo convite, propriedades autorizadas e não incluídas e a revogação na organização convidante com o mesmo token.

O teste HTTP de planilhas envia arquivos XLSX e lê o conteúdo dos arquivos exportados. Ele verifica o bloqueio de importações e exportações entre organizações, permite o mesmo brinco em propriedades distintas e confere o brinco, a contagem e a linha original de cada ocorrência rejeitada na resposta `errors`.

## Executar localmente

Com o Docker local em execução e as dependências do backend instaladas (`npm ci`), execute o comando na raiz do backend.

```sh
npm run test:multitenancy
```

O comando inicia um PostgreSQL 17 descartável, aplica as migrações `0000` a `0028` sobre o esquema de teste com dados sintéticos, executa a auditoria e as regressões SQL e roda as suítes de isolamento pela API e do repositório de alertas. A auditoria atual inclui a leitura de alertas por conta, os convites, o histórico organizacional e sua projeção por propriedade. A suíte da API cria seu próprio login PostgreSQL membro de `buffs_api`. O comando usa uma senha temporária e uma porta disponível em `127.0.0.1`, fornece a URL do banco descartável ao Jest e remove o contêiner ao sair. Se alguma etapa falhar, o comando retorna erro.

Para rodar somente a auditoria e as regressões SQL, use `bash test/seguranca/integridade-e-papel-api-postgres.sh`.

## Ensaio pontual de migração e restauração

Na raiz do backend, com Docker local e as dependências instaladas, execute:

```sh
bash test/seguranca/integridade-e-papel-api-postgres.sh --ensaio-migracao
```

1. O roteiro cria um banco fictício local, prepara registros de duas organizações em potencial e aplica as migrações até a `0007`.
2. Gera um dump dentro do contêiner e restaura em um banco separado. Compara o esquema, os privilégios e os dados do banco restaurado com os da origem. Os papéis PostgreSQL são compartilhados pelos dois bancos no mesmo contêiner.
3. Aplica a `0008` na cópia e compara o conteúdo de todas as tabelas legadas, preservando os registros e os valores das colunas já existentes. As regressões conferem os vínculos e as políticas enquanto o roteiro aplica as migrações até a `0014`.
4. Executa a auditoria de RLS no esquema migrado. A suíte da API usa um esquema de teste próprio no mesmo banco restaurado para validar a sincronização, os jobs de alertas e maturidade e a importação e exportação de búfalos com um login restrito.

O ensaio usa o esquema sintético da suíte e credenciais temporárias. O contêiner e o dump são removidos ao sair. Para as próximas validações, use o comando regular `npm run test:multitenancy`.
