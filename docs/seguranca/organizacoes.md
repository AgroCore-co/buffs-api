# Organizações e escopo de acesso

- `GET /organizacoes` lista as organizações da conta autenticada. `POST /organizacoes` permite a uma conta de proprietário criar uma organização e se tornar administradora.
- Nas rotas operacionais, `X-Organizacao-Id` seleciona uma organização vinculada à conta. Com um único vínculo, a seleção é automática. Contas com mais de um vínculo precisam enviar o cabeçalho. Nas rotas de descoberta de organizações, perfil próprio e sessão, a seleção é dispensada.
- O cargo de organização controla sua administração. O acesso às operações de cada fazenda continua baseado na propriedade e no cargo local. A primeira propriedade de uma conta sem organização cria o vínculo administrativo na mesma transação.
- `GET /organizacoes/membros` exige administração da organização selecionada. Cada membro tem `idUsuario`, `cargo` organizacional e `propriedades`, uma lista de objetos com `idPropriedade`, `nome` e `cargo` local. A lista inclui a titularidade ativa como `PROPRIETARIO`, exclui propriedades removidas e retorna uma lista vazia para membros sem vínculo ativo.
- `DELETE /organizacoes/membros/:idUsuario` exige administração da organização selecionada e remove todos os vínculos locais daquele membro nessa organização. A identidade da conta e os vínculos nas demais organizações são preservados.
- O cadastro de funcionário cria o vínculo com a organização e com sua propriedade. O titular ou gerente autorizado pode vincular um membro da mesma organização a uma fazenda em `POST /usuarios/funcionarios/:idUsuario/propriedade/:idPropriedade`, enviando o `cargo` da fazenda no corpo. Gerentes podem atribuir cargos de funcionário e veterinário.
- A seleção e a autorização por organização ocorrem no NestJS. O PostgreSQL verifica, por chaves estrangeiras compostas, a consistência entre organização, proprietário, membros e fazendas. Transferências de fazendas entre organizações são rejeitadas pelo banco.

A migração `0019_vinculos-ativos-membros.sql` limita a consulta administrativa à organização ativa. A atribuição, a alteração e a remoção de cargos locais continuam nas rotas existentes. São elas `POST /usuarios/funcionarios/:idUsuario/propriedade/:idPropriedade`, `PATCH /usuarios/:id/cargo` e `DELETE /usuarios/funcionarios/:idUsuario/propriedade/:idPropriedade`. O `PATCH` recebe `idPropriedade` e `cargo` no corpo. As permissões locais são consultadas a cada requisição, de modo que a mudança vale com o mesmo token.

### Administração de cargos da organização

A migração `0024` habilita `PATCH /organizacoes/membros/:idUsuario/cargo`. Envie `{"cargo":"ADMIN"}` para promover um membro ou `{"cargo":"MEMBRO"}` para rebaixar um administrador. A rota usa a organização ativa e exige o cargo `ADMIN`. Uma alteração bem-sucedida retorna HTTP 204. A repetição do cargo atual também retorna HTTP 204. Um vínculo ausente na organização retorna HTTP 404.

O administrador pode rebaixar o próprio cargo quando houver outro administrador na organização. A tentativa de rebaixar o último retorna HTTP 409. O PostgreSQL serializa promoção, rebaixamento e revogação administrativa na mesma organização e revalida a autoridade do solicitante depois de obter o bloqueio. A exclusão do vínculo pela rota de revogação continua reservada a alvos com cargo `MEMBRO`.

Cada mudança efetiva grava `CARGO_ORGANIZACAO_ALTERADO` na mesma transação, com ator, membro e cargos anterior e novo. Os vínculos por propriedade e os cargos em outras organizações são preservados. As permissões administrativas são atualizadas na próxima requisição com o mesmo token.

### Saída voluntária

A migração `0025` adiciona `DELETE /organizacoes/membros/me`. A rota usa a conta autenticada e a organização ativa, selecionada por `X-Organizacao-Id` para contas com vários vínculos. A saída bem-sucedida retorna HTTP 204 e encerra o vínculo organizacional e os vínculos locais por propriedade na mesma transação. A conta e os acessos das outras organizações continuam disponíveis com o mesmo token.

A saída do último administrador ou de um titular retorna HTTP 409. A titularidade inclui propriedades removidas que ainda referenciam o vínculo. O PostgreSQL serializa a saída com a troca de cargo e a revogação administrativa na mesma organização.

A auditoria registra `VINCULO_ORGANIZACAO_REVOGADO` e as revogações por propriedade com a própria conta como autora. Se uma transação for revertida, o vínculo e seu histórico voltam ao estado anterior.

### Transferência de titularidade

A migração `0026` adiciona `PATCH /propriedades/:id/titularidade`. Envie `{"idNovoTitular":"<uuid>"}`. A conta autenticada precisa ser titular atual da propriedade e administradora da organização ativa. O novo titular precisa ter vínculo com a mesma organização. A operação retorna HTTP 204 e preserva os cargos organizacionais e os vínculos explícitos de propriedade. Propriedades removidas podem mudar de titular e continuam removidas.

O PostgreSQL serializa a transferência com a saída, a revogação e a troca de cargos da organização. As permissões de titular refletem a mudança na requisição seguinte com o mesmo token. Se o titular anterior tiver um vínculo local explícito, ele passa a ter as permissões desse cargo.

Cada alteração grava `TITULARIDADE_PROPRIEDADE_TRANSFERIDA` na mesma transação e informa `idAtor`, `idPropriedade`, `idTitularAnterior` e `idUsuario` (o novo titular). Na consulta de auditoria, o filtro de conta desse evento corresponde ao novo titular. Solicitar a transferência para o próprio titular retorna HTTP 204 sem gerar um evento.

### Restauração de propriedades

A migração `0027` adiciona `PATCH /propriedades/:id/restaurar`. O titular atual precisa ser administrador da organização ativa. A requisição retorna HTTP 204 e atualiza a data de modificação quando reativa a propriedade. Repetir a operação em uma propriedade ativa retorna HTTP 204 sem gerar outro evento. A restauração grava `PROPRIEDADE_RESTAURADA` na mesma transação, com o titular como ator e conta afetada.

A restauração e a transferência de titularidade usam o mesmo bloqueio por organização. O PostgreSQL confere a titularidade depois de obter o bloqueio. A propriedade volta às listagens ativas e à sincronização para quem conserva acesso pelo vínculo atual. Registros filhos removidos continuam excluídos das listagens operacionais, e suas marcações de exclusão permanecem disponíveis na sincronização conforme o cursor usado. Vínculos revogados continuam sem acesso.

`DELETE /propriedades/:id` continua marcando a remoção lógica e exige o titular atual na organização ativa. O papel da API usa funções específicas para alterar o estado de remoção.

### Filtros e paginação de membros

A partir da migração `0023`, `GET /organizacoes/membros` aceita `idPropriedade`, `cargoOrganizacao` (`ADMIN` ou `MEMBRO`) e `cargoPropriedade` (`PROPRIETARIO`, `GERENTE`, `FUNCIONARIO` ou `VETERINARIO`). Ao combinar propriedade e cargo local, ambos devem corresponder ao mesmo vínculo ativo. O filtro seleciona os membros e cada item retorna todas as propriedades ativas do membro na organização.

Sem parâmetros, a rota retorna o array completo. Com parâmetros de consulta, retorna `{ data, proximoCursor }` em ordem crescente de `idUsuario`. Use `cursor=inicio` ou omita o cursor para a primeira página. `limit` aceita de 1 a 100 e tem valor padrão 50. Continue com o `proximoCursor` e os mesmos filtros. A última página retorna `proximoCursor: null`. Se o membro sair da organização ou deixar de corresponder aos filtros, o cursor retorna HTTP 400.

## Convites para contas existentes

A migração `0017_convites-organizacao.sql` cria os convites e seus vínculos por propriedade. As duas tabelas têm RLS ativo e os papéis de execução acessam os dados apenas pelas funções previstas no PostgreSQL.

- `POST /organizacoes/convites` emite um convite na organização selecionada. O corpo contém `idUsuario`, o UUID local da conta destinatária, e `propriedades`, uma lista de objetos com `idPropriedade` e `cargo`. O administrador da organização pode conceder os cargos que pode administrar naquela propriedade. O convite vence em sete dias. Uma conta com vínculo ou convite pendente na mesma organização recebe HTTP 409.
- `GET /organizacoes/convites` lista apenas os convites pendentes e válidos da conta autenticada. A resposta inclui a organização, a validade e as propriedades com os respectivos cargos.
- `POST /organizacoes/convites/:idConvite/aceitar` dispensa a seleção de organização. Somente a conta destinatária pode aceitar. O PostgreSQL revalida as permissões do emissor e o estado das propriedades. O aceite grava o vínculo organizacional `MEMBRO` e todos os vínculos de propriedade em uma transação. Em aceites concorrentes, um retorna HTTP 200 e o outro HTTP 409. Um convite expirado retorna HTTP 410 enquanto estiver registrado.
- `DELETE /organizacoes/membros/:idUsuario` revoga o acesso à organização selecionada e remove seus vínculos por propriedade. O convite consumido continua sem poder ser reutilizado. Os acessos às demais organizações ficam disponíveis com o mesmo token.

O destinatário encontra e aceita o convite pela API autenticada, sem depender de envio externo. Execute `npm run test:multitenancy` para validar o fluxo no backend local.

### Administração dos convites emitidos

A migração `0018_administracao-convites-organizacao.sql` mantém a autoria e a data do cancelamento e libera a emissão de outro convite para a mesma conta.

- `GET /organizacoes/convites/emitidos` lista apenas convites da organização selecionada e exige seu papel de administrador. A resposta inclui o destinatário, os estados `PENDENTE`, `ACEITO`, `CANCELADO` e `EXPIRADO` e os cargos por propriedade. A listagem do destinatário continua exibindo apenas convites pendentes e válidos.
- Sem parâmetros, a rota retorna o array completo. A partir da migração `0022`, qualquer parâmetro de consulta aceito ativa a resposta paginada `{ data, proximoCursor }`. Combine `estado`, `idUsuario` (a conta destinatária), `de` e `ate` (o período de emissão). Os limites do período são inclusivos. Datas simples incluem o dia inteiro em UTC e instantes exigem fuso explícito.
- A primeira página aceita `cursor=inicio` ou a omissão do cursor. Use `limit` de 1 a 100 (padrão 50) e mantenha os filtros ao enviar o `proximoCursor` da resposta. A ordem é por emissão decrescente e ID crescente. A última página retorna `proximoCursor: null`. O cursor precisa identificar um convite da organização ativa que ainda corresponda aos filtros. Se o convite mudar de estado e sair do filtro, a consulta com aquele cursor retorna HTTP 400.
- `DELETE /organizacoes/convites/:idConvite` cancela um convite pendente e retorna HTTP 204. O convite permanece no histórico administrativo, desaparece da listagem do destinatário e seu aceite passa a retornar HTTP 409. Emita um novo convite pelo mesmo `POST /organizacoes/convites`, com as propriedades e os cargos corrigidos. Um convite expirado pode ser substituído pelo fluxo de emissão existente.
- Aceite e cancelamento disputam a mesma linha no PostgreSQL. Se o cancelamento vencer, nenhum vínculo é criado. Se o aceite vencer, o cancelamento retorna HTTP 409 e o desligamento do membro continua pelo endpoint de revogação.

## Auditoria de convites e vínculos

A migração `0020_auditoria-organizacao.sql` registra emissões, aceites e cancelamentos de convites, criações e revogações de vínculos e mudanças de cargo. O evento é gravado na mesma transação da operação. A revogação de um membro também registra os vínculos locais removidos em cascata. Alterações sem mudança efetiva de cargo ficam fora do histórico.

`GET /organizacoes/auditoria` lista os eventos da organização selecionada para seus administradores, do mais recente ao mais antigo. Cada evento identifica o ator, a conta afetada e, conforme o tipo, a propriedade, o convite, os cargos anterior e novo ou os cargos por propriedade do convite. Operações administrativas no banco sem identidade de requisição podem aparecer sem ator.

- Combine `de`, `ate`, `tipo`, `idUsuario` e `idPropriedade`. Datas no formato `AAAA-MM-DD` incluem o dia inteiro em UTC. Instantes devem estar em ISO 8601 com fuso explícito. Os dois limites são inclusivos. `idUsuario` filtra a conta afetada, e `idPropriedade` inclui eventos de convites que citam a propriedade.
- Com `page` e `limit`, a resposta continua sendo uma lista. Para paginar por cursor, envie `cursor=inicio` e use o `proximoCursor` retornado na requisição seguinte, com os mesmos filtros. A resposta nesse modo contém `data` e `proximoCursor`, que vale `null` na última página. `limit` funciona nos dois modos. Enviar `page` e `cursor` juntos retorna HTTP 400.
- O cursor retoma a consulta depois do último evento recebido, com data e ID como critérios de ordenação. Novos eventos mais recentes ficam disponíveis ao reiniciar a consulta. Cursores inexistentes ou fora do escopo da consulta retornam HTTP 400.

O papel de execução da API tem acesso de leitura via RLS. A escrita é feita pelas funções dos gatilhos. O histórico começa com a migração. Execute `npm run test:multitenancy` para verificar rollback, aceite concorrente e isolamento entre organizações.

## Migração 0008

Aplique `drizzle/0008_organizacoes-e-vinculos.sql` com o papel de migrações, após a `0007`. Inicie localmente a versão do backend que grava os vínculos obrigatórios. Cada dono recebe uma organização para suas fazendas e os cargos locais existentes são preservados. Fazendas sem dono são agrupadas individualmente, com os vínculos legados que já existiam.

O endereço de uma nova propriedade deve ter sido cadastrado pela conta que o utiliza ou já estar vinculado à organização selecionada. Endereços legados sem vínculo precisam ser cadastrados novamente antes do uso.

## RLS no rebanho

A migração `0009_rls-rebanho.sql` adiciona políticas de leitura e escrita em `bufalo`, `grupo` e `lote`. Use um PostgreSQL local já migrado até a `0008`. No backend, configure `DATABASE_URL` com um login membro de `buffs_api`, sem propriedade das tabelas e sem `BYPASSRLS`.

- A API valida a organização e configura a identidade em cada transação PostgreSQL iniciada no escopo da requisição. A política exige uma propriedade ativa da organização selecionada e um vínculo de proprietário ou funcionário. A aplicação continua validando o cargo da operação.
- Os jobs de alertas e maturidade recebem escopo de uma única propriedade por transação. Consultas do papel da API sem contexto recebem zero linhas nas três tabelas protegidas.
- Consultas avulsas usam transações curtas. Transações explícitas mantêm a atomicidade, e o contexto do PostgreSQL é descartado ao fim de cada transação, inclusive em rollback. As demais tabelas operacionais continuam sob autorização do NestJS e as políticas por papel da API.

Para reverter a `0009` no PostgreSQL local, reverta primeiro a `0010`, se estiver aplicada. Em seguida, remova a política `buffs_api_escopo_rebanho` das três tabelas e depois remova a função `public.buffs_acesso_rebanho(uuid)`, na mesma transação.

A suíte com `BUFFS_TEST_DATABASE_URL` apontando para um PostgreSQL descartável aplica a migração em um esquema de teste. Ela verifica requisições HTTP, operações SQL com o papel restrito e reutilização de uma conexão após sucesso e rollback.

## RLS em reprodução, vacinação e zootecnia

Aplique `0010_rls-reproducao-saude-zootecnia.sql` após a `0009` no PostgreSQL local. A política cobre coberturas, material genético, eventos sanitários e medicações. Como a vacinação usa as tabelas sanitárias compartilhadas, os demais tratamentos recebem o mesmo isolamento.

Nos dados zootécnicos, a propriedade continua vindo do animal. A política consulta o búfalo sob o RLS do rebanho. Registros sem animal acessível ficam invisíveis ao papel da API. As políticas também preservam o escopo de uma propriedade nos jobs de alertas.

Para reverter a `0010`, reverta primeiro a `0011`, se estiver aplicada. Em seguida, remova a política `buffs_api_escopo_propriedade` das cinco tabelas e renomeie `public.buffs_acesso_propriedade(uuid)` de volta para `buffs_acesso_rebanho`, na mesma transação.

## RLS em produção de leite e alimentação

Aplique `0011_rls-producao-leite-alimentacao.sql` após a `0010` no PostgreSQL local. A política usa a propriedade do registro para ciclos de lactação, ordenhas, estoque de leite, retiradas, laticínios, definições e registros de alimentação.

As chaves estrangeiras compostas continuam exigindo a mesma propriedade entre ordenha, animal e ciclo, entre retirada e laticínio, e entre registro alimentar, grupo e definição. O cadastro de alimentação conserva a transação que valida os vínculos e grava o registro. A sincronização usa o escopo da requisição e os alertas de produção mantêm o escopo da propriedade do job.

Para reverter a `0011` no PostgreSQL local, reverta primeiro a `0012`, se estiver aplicada. Em seguida, remova a política `buffs_api_escopo_propriedade` das sete tabelas na mesma transação.

## RLS em alertas e movimentações de lote

Aplique `0012_rls-alertas-movimentacoes-lote.sql` após a `0011` no PostgreSQL local. As políticas restringem leituras e gravações de `alertas` e `movlote` ao escopo da propriedade. Os vínculos de alertas com animais e de movimentações com grupos e lotes de origem e destino continuam validados pelas chaves estrangeiras compostas.

O job de alertas consulta e grava registros na propriedade agendada. Os testes executam os agendadores de tratamentos e de maturidade com o papel restrito, incluindo o bloqueio de uma propriedade, a deduplicação de alertas pendentes e a exclusão de propriedades removidas. As rotas de sincronização de alertas e lotes preservam os marcadores de exclusão lógica dentro do escopo autenticado. As movimentações são consultadas nas rotas de `/mov-lote`.

Para reverter a `0012` no PostgreSQL local, reverta primeiro a `0013`, se estiver aplicada. Em seguida, remova a política `buffs_api_escopo_propriedade` das duas tabelas na mesma transação.

## RLS em propriedades, endereços e vínculos

Aplique `0013_rls-propriedades-enderecos-vinculos.sql` após a `0012` no PostgreSQL local, com o papel responsável pelas tabelas. O RLS protege propriedades, endereços, a lista de organizações e os vínculos com organizações e propriedades.

- A descoberta de organizações usa a identidade autenticada antes de ler o cabeçalho de seleção. Um administrador pode revogar um membro na organização ativa. A revogação remove os vínculos com as propriedades daquela organização e vale para as requisições subsequentes da mesma sessão, incluindo a leitura do endereço da fazenda no perfil do usuário.
- Na primeira propriedade, a organização, o vínculo administrativo e a fazenda são gravados na mesma transação. O endereço anterior ao vínculo pertence ao seu criador e pode ser editado após o vínculo com uma fazenda autorizada. Endereços legados compartilhados podem ser lidos pelos usuários autorizados nas respectivas fazendas. A edição e a exclusão ficam bloqueadas enquanto o endereço estiver vinculado a organizações diferentes.
- Os jobs obtêm apenas chaves e nomes de propriedades ativas antes de iniciar. A execução de cada job continua restrita à propriedade agendada. As funções auxiliares com privilégios do proprietário usam caminho de busca fixo e ficam reservadas ao papel da API entre os papéis de execução.

As regressões locais cobrem cadastro de proprietário com autenticação simulada, cadastro de endereço, primeira propriedade, revogação e continuidade dos jobs.

## RLS em perfis, catálogo global e ETL legado

Aplique `0014_rls-perfis-catalogo-etl.sql` após a `0013` no PostgreSQL local. O titular pode consultar e atualizar os próprios dados pessoais. Proprietários e gerentes podem ler perfis vinculados às propriedades que administram na organização selecionada. Alterações de cargo, identidade e e-mail ficam fora da permissão de atualização do perfil. A revogação do vínculo também encerra a leitura administrativa desse perfil nas propriedades revogadas.

A autenticação resolve somente ID, cargo e nome pelo identificador verificado no token. A verificação de duplicidade retorna apenas se o cadastro já existe. Os registros de ordenha e alimentação preservam o nome do autor para quem pode consultar o registro, sem dar acesso ao perfil completo.

O catálogo de raças continua global para contas autenticadas em `GET /racas` e `GET /sync/racas`. A Data API segue sem acesso direto ao catálogo. Em bancos com `etl_jobs`, a migração revoga privilégios indevidos de tabela e coluna e acrescenta uma política restritiva para o papel da API. As regressões verificam também que rotas do ETL antigo continuam fora do módulo ativo.
