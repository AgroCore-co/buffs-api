# Fase 1 — autorização e isolamento do backend BUFFS

**Parecer sobre d975f39** — iniciar o desenho de organizações, mas bloquear a entrada de clientes independentes até fechar os controles abaixo. A propriedade é a fronteira operacional atual. Não há evidência nesta revisão de que dados reais tenham sido acessados indevidamente.

## Cobertura e limites

[Inventário por operação](inventario-autorizacao.md) com 31 arquivos, 32 controllers, 145 GET, 51 POST, 25 PATCH e 23 DELETE. Das 244 operações, 240 declaram SupabaseAuthGuard e 19 combinam RolesGuard com @Roles. As quatro exceções ao JWT são saúde básica, cadastro de proprietário, login e renovação. Swagger é registrado separadamente em src/main.ts. Confirmar a política de exposição do Swagger e do diagnóstico detalhado por ambiente.

A contagem é de declarações no código. Os achados combinam leitura dos controllers, serviços, repositórios e esquema com a execução da suíte existente. Um guard de autenticação identifica o usuário. PropertyExistsGuard verifica existência e não verifica vínculo. RolesGuard permite prosseguir sem metadados. Permissões no serviço podem complementar esses controles. A ausência de um decorator isolado não foi tratada como prova de falha.

**Verificação local** — 263 testes passaram em 51 suítes, 7 foram ignorados em 4 suítes que exigem PostgreSQL isolado (alertas, saúde, parto e sincronização). Outros 18 passaram em test/sync.e2e-spec.ts com dependências simuladas. Não foram executados cadastros reais, testes entre contas em produção nem chamadas ao ETL e à IA externos. Não houve verificação ao vivo das credenciais, políticas ou registros. Os resultados não certificam o comportamento de todas as rotas em execução.

## P0 — corrigir antes de compartilhar dados entre clientes

### 1. Saúde e zootecnia

- **Vacinação.** [Serviço](../../src/modules/saude-zootecnia/vacinacao/vacinacao.service.ts#L59) e [repositório](../../src/modules/saude-zootecnia/vacinacao/repositories/vacinacao.repository.drizzle.ts#L152). A criação resolve o autor, mas falta vincular o animal e a medicação à propriedade autorizada. As operações por animal, ID e removidos não recebem o escopo do usuário. Há delegação ao repositório sanitário geral, inclusive [listagem sem propriedades](../../src/modules/saude-zootecnia/dados-sanitarios/repositories/dados-sanitarios.repository.drizzle.ts#L282). Exigir propriedade ativa e tipo vacina também para leitura individual, alteração, remoção e restauração. Aplicar o mesmo filtro à contagem.
- **Dados zootécnicos.** [Serviço](../../src/modules/saude-zootecnia/dados-zootecnicos/dados-zootecnicos.service.ts#L27). A listagem por propriedade verifica acesso. Leitura por animal, criação, detalhe, alteração, exclusão, restauração e listagem com removidos precisam do mesmo controle pelo búfalo. A identidade do autor não comprova acesso ao animal.
- **Aceite.** Duas propriedades com vacinação, tratamento comum e pesagem ativos e removidos. Cada usuário só vê seus dados, totais e histórico. Nenhuma gravação indevida ou restauração de um tratamento comum como vacina. Preservar os controles do serviço sanitário e de medicamentos.

### 2. Produção e indústria

- **Produção diária e retiradas.** As listagens gerais recebem somente paginação. [Estoque](../../src/modules/producao/producao-diaria/repositories/producao-diaria.repository.drizzle.ts#L25) e [coleta](../../src/modules/producao/retirada/repositories/retirada.repository.drizzle.ts#L55) filtram apenas exclusão lógica, inclusive no total. Tornar obrigatório o conjunto de propriedades ativas autorizado na consulta e na contagem. Conjunto vazio não pode produzir consulta global.
- **Troca de referências.** Os serviços verificam o registro atual e repassam a alteração. Os repositórios aceitam novos vínculos em [estoque](../../src/modules/producao/producao-diaria/repositories/producao-diaria.repository.drizzle.ts#L80), [coleta](../../src/modules/producao/retirada/repositories/retirada.repository.drizzle.ts#L139) e [ordenha](../../src/modules/producao/ordenha/repositories/ordenha.repository.drizzle.ts#L223). Tornar a propriedade imutável no CRUD comum ou exigir transferência explícita e autorizada. Validar indústria da coleta, animal e ciclo da ordenha contra o estado final. Repetir no update as garantias da criação.
- **Registros órfãos.** Há validação condicional à presença da propriedade em lactação, ordenha, produção diária, retiradas e laticínios. Exemplos em [ciclos](../../src/modules/producao/lactacao/lactacao.service.ts#L393) e [coletas](../../src/modules/producao/retirada/retirada.service.ts#L192). Negar acesso operacional quando o vínculo não puder ser comprovado. Levantar dados nulos antes de impor restrições. A existência desses dados não foi verificada.
- **Aceite.** Conferir primeira e última página, soma, total e registros removidos. Alterações com destino incompatível devem manter o registro original e seus agregados intactos.

### 3. Rebanho, reprodução e referências entre propriedades

- [Búfalos](../../src/modules/rebanho/bufalo/bufalo.service.ts#L764). A mudança em lote valida os animais e grava o grupo de destino sem verificar se cada animal pertence à propriedade do grupo. A busca por grupo confia nessa relação. Validar destino e conjunto completo antes da escrita atômica. Reutilizar as verificações de grupo, pais e material da planilha no cadastro comum e na edição. A validação de circularidade não cobre autorização.
- [Coberturas](../../src/modules/reproducao/cobertura/cobertura.service.ts#L119) e [material genético](../../src/modules/reproducao/material-genetico/material-genetico.service.ts#L71). A receptora é validada. Macho, sêmen, doadora e búfalo de origem exigem autorização coerente na criação e edição. Definir compartilhamento genético como exceção explícita. Até lá restringir a referência ao escopo autorizado.
- [Genealogia](../../src/modules/reproducao/genealogia/genealogia.service.ts#L17) verifica a raiz. Consultas de parentes e [nomes de candidatos](../../src/modules/reproducao/genealogia/repositories/genealogia.repository.drizzle.ts#L86) usam IDs. Validar cada relação retornada, inclusive resultados da simulação externa. Testar ancestrais históricos e candidatos fora do escopo sem divulgar nomes ou identificadores privados.
- [Propriedade e endereço](../../src/modules/gestao-propriedade/propriedade/repositories/propriedade.repository.drizzle.ts#L23). A criação associa o endereço informado e o dono autenticado. A autorização posterior do endereço depende dessa associação. Exigir titularidade do endereço na associação ou criá-lo junto com a propriedade. Impedir que editar um endereço compartilhado altere outra organização sem autorização.
- **Aceite.** Incluir um usuário autorizado em duas propriedades. Mesmo assim, uma operação na primeira não deve criar vínculos incompatíveis com a segunda. Validar também registros antigos inconsistentes e lotes com um único item inválido.

### 4. Identidade, acesso de funcionários e catálogos globais

- A [estratégia JWT](../../src/modules/auth/supabase.strategy.ts#L29) aceita identidade sem perfil local para permitir cadastro. Restringir esse estado a operações explícitas de cadastro. Exigir perfil ativo nas demais rotas. Padronizar a resolução da identidade pelo sub do token, inclusive no [perfil próprio](../../src/modules/usuario/controller/usuario.controller.ts#L32). Remover a dependência de e-mail para autorização.
- O [AuthHelper](../../src/core/services/auth-helper.service.ts#L60) recalcula vínculos de dono e funcionário sem cache. Preservar essa atualização imediata. A [consulta de funcionário](../../src/modules/usuario/repositories/usuario-propriedade.repository.drizzle.ts#L29) lê apenas a associação, sem verificar se a propriedade continua ativa. Filtrar propriedades removidas na origem, inclusive em sincronização e relatórios.
- [Cadastro de funcionário](../../src/modules/auth/auth-facade.service.ts#L180) concede todas as propriedades do solicitante quando o destino é omitido. Exigir seleção explícita e permissão para administrar cada destino. Validar também o endereço. Salvar perfil e vínculos locais em uma transação com compensação da identidade externa em caso de erro.
- O [cargo pertence ao usuário](../../src/database/schema.ts#L432) e o [vínculo](../../src/database/schema.ts#L788) não expressa cargo por propriedade. Separar administrar um vínculo de alterar ou excluir a conta global. Definir quais cargos podem ler, criar, editar, excluir, restaurar, exportar e delegar acesso. Avaliar a permissão para a propriedade da operação, inclusive quando a pessoa é dona em uma e funcionária em outra.
- [Raças](../../src/modules/rebanho/raca/raca.controller.ts#L59) são compartilhadas e as escritas exigem JWT sem autorização administrativa específica. Definir o responsável pelo catálogo. Recomendo leitura compartilhada e escrita reservada à administração da plataforma. Se houver cadastros privados, separá-los do catálogo global também no sync.
- **Aceite.** Perfil ausente, vínculo revogado, propriedade removida e cargo insuficiente devem impedir alterações. Omitir propriedade no cadastro não concede acesso. Remover um funcionário de uma propriedade preserva os demais vínculos e sua identidade.

## P1 — condições para liberar o multitenancy

### Integrações e processos internos

- O [cliente ETL](../../src/modules/data-ingestion/services/etl-http-client.service.ts#L49) envia o ID do usuário ao consultar um job. A autorização final depende do serviço externo. Não foi possível confirmar seu comportamento. Antes de habilitar a integração para clientes independentes, comprovar a titularidade do job e a autorização atual para a propriedade. Registrar solicitante e propriedade na submissão e verificar ambos no status e na entrega. Manter a integração indisponível nesse cenário se a garantia não for demonstrada.
- [Alertas](../../src/modules/alerta/alerta.scheduler.ts) percorrem propriedades ativas. O [agendamento de maturidade](../../src/modules/rebanho/bufalo/bufalo.scheduler.ts#L46) solicita uma página global de até mil animais ativos. Usar identidade de serviço com permissão limitada à tarefa, processar todas as páginas por propriedade e registrar resultados separados. A necessidade de isolamento independe da tecnologia de fila.
- Em búfalos, grupos, raças e definições alimentares há invalidação global de cache. Isso pode afetar o desempenho das outras propriedades. Não demonstra leitura indevida. Invalidar pelo escopo dos dados, autorizar antes de consultar o cache e incluir organização, propriedade e, quando necessário, usuário e permissão na chave. Evitar registrar tokens, conteúdo de planilhas e dados pessoais desnecessários nos logs.

### Banco e consistência das escritas

O [levantamento anterior](relatorio-uso-supabase.md) registrou 23 tabelas com RLS e privilégios diretos revogados para anon e authenticated, mas conexão da API com postgres e BYPASSRLS. Confirmar o papel efetivo em cada ambiente. Papéis com BYPASSRLS ignoram as políticas. [PostgreSQL 17](https://www.postgresql.org/docs/17/ddl-rowsecurity.html) e [Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security).

1. Exigir escopo em consultas operacionais. Separar consultas administrativas globais. Incluir propriedade e vigência do vínculo na própria operação de escrita, conferindo linhas afetadas. Nas operações compostas, usar transação e controlar alterações concorrentes dos vínculos e referências.
2. Classificar tabelas em globais, de identidade, de organização e de propriedade. Localizar referências inconsistentes e registros órfãos em uma cópia isolada. Corrigir ou segregar antes de exigir chaves obrigatórias e referências compostas que garantam a mesma propriedade. Definir unicidade do brinco normalizado por propriedade se essa for a regra aprovada.
3. Separar credenciais de migração e execução. Testar um papel de aplicação sem propriedade das tabelas e sem BYPASSRLS, com políticas de leitura e escrita e contexto definido pelo servidor dentro da transação. Com pool, provar que o contexto não passa para a requisição seguinte. Não trocar a credencial em produção antes de testar políticas e rotinas internas.

## Cobertura por módulo

A tabela reúne controles observados e verificações pendentes. As referências P0 apontam para as seções numeradas acima. O inventário traz cada método, inclusive os que compartilham o mesmo serviço.

| Controllers | Rotas | Controle observado e ação necessária |
|---|---:|---|
| Health | 2 | Saúde básica pública e detalhada autenticada. Restringir detalhes operacionais conforme o ambiente. |
| Auth, Usuario | 14 | JWT e verificações no serviço. P0 4 para perfil, delegação, cargo e desligamento. |
| Propriedade, Endereco, Lote | 15 | Há controles de dono e grupo. P0 3 e 4 para associação de endereço e vigência. Testar troca de grupo do lote. |
| Bufalo, Grupo, MovLote | 44 | Há validações por animal e propriedade. P0 3 para destino em lote. Conferir origem, destino e histórico após movimentação. |
| Raca | 5 | Catálogo compartilhado. P0 4 para administração. |
| AlimentacaoDef, Registros | 10 | Há validação de propriedade e relações na criação. Testar alteração, remoção e acesso após desvinculação do grupo ou definição. |
| Lactacao, Ordenha, Laticinios | 28 | Controles condicionais. P0 2 para órfãos, mudanças de ciclo e referências. |
| ProducaoDiaria, Retirada | 16 | P0 2 para consultas gerais, contagens e alterações. |
| PredicaoProducao | 1 | Árvore do animal antes do cache por usuário e animal. Testar revogação com cache preenchido. |
| Cobertura, ResumoReprodutivo | 13 | Animal principal verificado. P0 3 para referências e dados agregados. |
| Genealogia, Simulacao, MaterialGenetico | 13 | P0 3 para parentes, candidatos e origem do material. |
| DadosSanitarios, Medicamentos | 20 | Serviços verificam acesso. Preservar bloqueio da migração global de doenças e testar concorrência nas escritas. |
| DadosZootecnicos, Vacinacao | 16 | P0 1 para escopo por animal, tipo sanitário, histórico e restauração. |
| Dashboard | 4 | Verificação antes do cache. Comparar todos os indicadores após revogação e mudança de propriedade. |
| Alertas | 8 | Há verificações de propriedade e animal. Definir se visto é confirmação da equipe ou leitura individual. Neste último caso registrar por usuário. |
| DataIngestion, DataIngestionJob | 9 | Planilha local valida relações por propriedade. Testar exportação e avisos de brincos sem revelar dados de outra fazenda. Validar contrato ETL. |
| Sync | 26 | Há validação de propriedades no [serviço](../../src/modules/sync/sync.service.ts#L250). Testar sincronização inicial e incremental, marcadores de exclusão, catálogo global e revogação. |
| **Total** | **244** | **32 controllers** |

## Ordem de correção e critério de saída

1. Criar dados sintéticos em PostgreSQL isolado com dois proprietários independentes, duas fazendas do primeiro, uma do segundo, funcionário restrito, usuário com múltiplos vínculos e perfil sem acesso. Registrar resultados esperados de permissão por operação no inventário.
2. Cobrir primeiro saúde e listagens de produção com testes de regressão. Corrigir o cálculo de propriedades ativas e aplicar o filtro obrigatório nos repositórios. Em seguida fechar escritas com referências cruzadas, delegação e catálogo.
3. Para cada operação protegida, comprovar um caso permitido e um negado. Verificar respostas, totais, arquivos, efeitos persistidos e ausência de efeitos indiretos. Usar 401 para autenticação inválida, 403 para ação proibida e resposta uniforme de recurso inexistente para IDs privados fora do escopo. Conferir que rotas públicas só retornam os dados previstos.
4. Repetir após revogação com token ainda válido, cache aquecido e requisições concorrentes. Rodar as quatro suítes PostgreSQL hoje ignoradas e os novos testes em CI com o papel de execução planejado. Exigir resultado verificável para cada integração habilitada.
5. Definir se uma organização poderá possuir várias propriedades. Se sim, manter as duas fronteiras. A organização selecionada limita o conjunto de propriedades e cada vínculo limita as ações dentro dele. Repetir a matriz com organizações distintas antes da liberação.
