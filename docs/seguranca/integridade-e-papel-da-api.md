# Integridade e acesso PostgreSQL antes do multitenancy

## O que as migrações aplicam

1. [0005](../../drizzle/0005_integridade-vinculos-propriedade.sql) instala chaves compostas para que grupo, lote, pais, material genético, receptora, reprodutor, ordenha, ciclo, indústria e medicação permaneçam na propriedade do registro. No evento sanitário, o banco deriva a propriedade do animal. Os checks e as chaves estrangeiras começam como `NOT VALID`. A partir da migração, novas gravações e alterações de vínculos precisam satisfazer as regras. O escopo é derivado nos eventos sanitários antigos, sem transferir registros de negócio.
2. [0006](../../drizzle/0006_papel-restrito-api.sql) mantém RLS nas tabelas da aplicação, remove acesso direto de `PUBLIC`, `anon` e `authenticated` e rejeita privilégios efetivos remanescentes. O papel `buffs_api` é um grupo sem login, sem propriedade de tabelas e sem `BYPASSRLS`. Recebe leitura e gravação nas tabelas da API. A única exclusão física concedida é a de vínculos de funcionário. A remoção de propriedade passa a usar exclusão lógica.
3. [0007](../../drizzle/0007_validar-integridade-propriedade.sql) valida o histórico e cria o índice único de brincos por propriedade. Normaliza espaços externos e caixa, preserva o histórico removido e permite o mesmo código em fazendas diferentes. Uma falha reverte toda a validação. Nenhuma migração apaga duplicados nem corrige referências por suposição.

O PostgreSQL ainda não distingue o usuário final da requisição. A política de RLS permite ao papel privado da API operar nas linhas das propriedades que a aplicação atende. Jobs e consultas administrativas precisam desse alcance nesta etapa. O NestJS continua responsável pela autorização de cada usuário. RLS entre organizações exigirá contexto de identidade por transação e políticas próprias. [Políticas de segurança por linha do PostgreSQL](https://www.postgresql.org/docs/17/ddl-rowsecurity.html)

## Conferência do banco configurado

A revisão remota foi somente de leitura. As 23 tabelas de `public` têm RLS habilitado. Os papéis `anon` e `authenticated` tiveram zero tabelas com privilégios efetivos de leitura ou escrita na consulta de metadados. Nesse levantamento, a API se conectava como `postgres` com `BYPASSRLS`. O papel `buffs_api` e a coluna `usuariopropriedade.cargo` ainda não existiam nesse banco.

| Pendência histórica | Contagem |
|---|---:|
| Búfalo sem propriedade | 1 |
| Ciclo de lactação sem propriedade | 1 |
| Cobertura sem propriedade | 10 |
| Búfalo associado a grupo de outra propriedade | 1 |
| Coleta associada a indústria de outra propriedade | 1 |
| Evento sanitário associado a medicação de outra propriedade | 2 |
| Brincos normalizados repetidos na mesma propriedade | 6 grupos |

As contagens são por regra. Um registro pode aparecer em mais de uma verificação.

## Aplicação e verificação

- Em homologação, aplique primeiro a [0004 de cargos por propriedade](../../drizzle/0004_cargos-por-propriedade.sql) se ainda estiver pendente. Em seguida, aplique `0005` e `0006` usando o papel responsável pelas migrações e execução com interrupção no primeiro erro. O papel anterior da API continua funcional nesse intervalo. Use janela adequada para a atualização dos registros sanitários, criação dos índices e validação.
- Rode o [diagnóstico de integridade](sql/auditar-integridade-postgres.sql). Se houver contagens pendentes, corrija os vínculos legados com base no cadastro ou concilie os brincos repetidos antes de aplicar `0007`. O roteiro informa contagens, sem imprimir registros.
- Crie, pelo meio seguro de administração do projeto, um login exclusivo para a API, membro de `buffs_api`. Reserve `DIRECT_URL` ao usuário de migração e configure `DATABASE_URL` com esse login. Não conceda acesso ao login para `anon`, `authenticated`, `authenticator` ou `service_role`. Se usar o pooler do Supabase, valide a conexão com o login dedicado. [Papéis do PostgreSQL no Supabase](https://supabase.com/docs/guides/database/postgres/roles)
- Rode a [auditoria de permissões](sql/auditar-permissoes-postgres.sql) primeiro como administrador e depois como login da aplicação. Confirme que o login efetivo não é dono das tabelas, não tem `BYPASSRLS` ou privilégios administrativos e opera sob RLS. Confira objetos fora da lista de migração, rotinas expostas, papéis herdados e privilégios padrão do criador de novos objetos. A migração mantém as concessões existentes de `service_role`, que deve ficar reservada às integrações administrativas.
- Faça o teste de fumaça com a nova conexão em homologação. Inclua login, operações de propriedade, saúde, sincronização e agendamentos. O resultado da aplicação no projeto de teste está registrado abaixo.

As regressões de banco usam PostgreSQL 17 descartável. Cubrem vínculos inconsistentes, preservação e validação do histórico, colisões de brinco, negação a papéis da Data API, rollback de permissões herdadas e operações permitidas e proibidas para o login dedicado. [Roteiro de testes](../../test/seguranca/integridade-e-papel-api-postgres.sh)

## Saneamento e aplicação no projeto de teste

As migrações `0004` a `0007` foram aplicadas no projeto de teste `snvnrhebdsrgoknsmrnp` em uma transação, depois de um ensaio com rollback no mesmo banco. As 41 restrições de escopo foram validadas.

| Correção | Resultado |
|---|---:|
| Coberturas com propriedade recuperada pela receptora, com as demais referências compatíveis | 10 |
| Grupo de outra propriedade desvinculado do búfalo | 1 |
| Indústria externa desvinculada da coleta | 1 |
| Medicações externas desvinculadas dos eventos sanitários | 2 |
| Registros órfãos preservados fora das tabelas operacionais | 2 |
| Brincos provisórios atribuídos sem fundir animais | 6 |

A tabela administrativa `buffs_migracao.fase1_antes` guarda o estado anterior integral dos registros alterados. O búfalo e o ciclo sem evidência para atribuir propriedade foram arquivados após verificar que nenhuma chave estrangeira apontava para eles. Os vínculos externos foram removidos dos registros operacionais. O brinco duplicado foi mantido no cadastro mais antigo de cada grupo. Os demais animais receberam um código provisório `LEG` distinto. O código anterior permanece no arquivo e, quando vazio, em `brinco_original`.

O [executor de manutenção](../../scripts/aplicar-integridade-fase1.cjs) exige `--projeto-teste` e uma conexão administrativa explícita em `BUFFS_MIGRATION_DATABASE_URL`, por variável ou arquivo indicado com `--conexao-teste`. Ele confere o destino antes de conectar. Sem `--aplicar`, verifica todas as etapas e encerra com rollback. O [roteiro SQL de saneamento](../../drizzle/operacoes/sanear-legado-fase1.sql) roda entre `0004` e `0005`.

O login `buffs_api_login` ficou ativo na configuração local do backend, com a conexão administrativa preservada em `DIRECT_URL`. O [teste HTTP](../../scripts/verificar-api-papel-postgres.cjs) confirma RLS ativo para o login e ausência de acesso ao arquivo administrativo e ao ETL legado. Foram validadas seis respostas HTTP 200 em rotas autorizadas e duas 404 para a propriedade de outro usuário. O teste usa tokens que funcionam apenas na instância local e não autentica pelo serviço externo do Supabase. O isolamento entre propriedades continua sendo aplicado pela API.
