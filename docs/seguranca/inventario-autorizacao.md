# Inventário de autorização HTTP do BUFFS

Base d975f39 · 244 operações em 32 controllers. [Diagnóstico e critérios](auditoria-autorizacao.md).

Extração estática dos decorators TypeScript de classe e método. Os links apontam para o início de cada operação. Chamadas são referências diretas no corpo, sem expansão de auxiliares. Ausência de @Roles não implica ausência de autorização no serviço. Swagger e tarefas internas ficam fora da contagem.

## HealthController (2)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `GET /health` | [check](../../src/health/health.controller.ts#L8) | — | — | — |
| `GET /health/detailed` | [checkDetailed](../../src/health/health.controller.ts#L37) | SupabaseAuthGuard | — | — |

## AlertasController (8)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /alertas` | [create](../../src/modules/alerta/alerta.controller.ts#L49) | SupabaseAuthGuard | — | validatePropertyAccess, bufaloRepository.buscarBufaloSimples, alertasService.create |
| `GET /alertas` | [findAll](../../src/modules/alerta/alerta.controller.ts#L84) | SupabaseAuthGuard | — | alertasService.findAll, getUserProperties |
| `GET /alertas/propriedade/:id_propriedade` | [findByPropriedade](../../src/modules/alerta/alerta.controller.ts#L143) | SupabaseAuthGuard | — | validatePropertyAccess, normalizarNichos, alertasService.findByPropriedade |
| `GET /alertas/animal/:id_bufalo` | [findByAnimal](../../src/modules/alerta/alerta.controller.ts#L208) | SupabaseAuthGuard | — | normalizarNichos, alertasService.findByAnimal, getUserProperties |
| `GET /alertas/:id` | [findOne](../../src/modules/alerta/alerta.controller.ts#L268) | SupabaseAuthGuard | — | validateAlertAccess |
| `PATCH /alertas/:id/visto` | [setVisto](../../src/modules/alerta/alerta.controller.ts#L286) | SupabaseAuthGuard | — | validateAlertAccess, alertasService.setVisto |
| `DELETE /alertas/:id` | [remove](../../src/modules/alerta/alerta.controller.ts#L318) | SupabaseAuthGuard | — | validateAlertAccess, alertasService.remove |
| `POST /alertas/verificar/:id_propriedade` | [verificarAlertas](../../src/modules/alerta/alerta.controller.ts#L338) | SupabaseAuthGuard | — | validatePropertyAccess, alertasVerificacaoService.verificarPorPropriedade |

## AlimentacaoDefController (5)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `GET /alimentacoes-def/propriedade/:id_propriedade` | [findByPropriedade](../../src/modules/alimentacao/alimentacao-def/alimentacao-def.controller.ts#L26) | SupabaseAuthGuard, PropertyExistsGuard | — | resolveUserId, alimentacaoDefService.findByPropriedade |
| `GET /alimentacoes-def/:id` | [findOne](../../src/modules/alimentacao/alimentacao-def/alimentacao-def.controller.ts#L47) | SupabaseAuthGuard | — | resolveUserId, alimentacaoDefService.findOne |
| `POST /alimentacoes-def` | [create](../../src/modules/alimentacao/alimentacao-def/alimentacao-def.controller.ts#L62) | SupabaseAuthGuard | — | resolveUserId, alimentacaoDefService.create |
| `PATCH /alimentacoes-def/:id` | [update](../../src/modules/alimentacao/alimentacao-def/alimentacao-def.controller.ts#L86) | SupabaseAuthGuard | — | resolveUserId, alimentacaoDefService.update |
| `DELETE /alimentacoes-def/:id` | [remove](../../src/modules/alimentacao/alimentacao-def/alimentacao-def.controller.ts#L101) | SupabaseAuthGuard | — | resolveUserId, alimentacaoDefService.remove |

## RegistrosController (5)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /alimentacao/registros` | [create](../../src/modules/alimentacao/registros/registros.controller.ts#L26) | SupabaseAuthGuard | — | service.create |
| `GET /alimentacao/registros/propriedade/:id_propriedade` | [findByPropriedade](../../src/modules/alimentacao/registros/registros.controller.ts#L55) | SupabaseAuthGuard, PropertyExistsGuard | — | resolveUserId, service.findByPropriedade |
| `GET /alimentacao/registros/:id` | [findOne](../../src/modules/alimentacao/registros/registros.controller.ts#L82) | SupabaseAuthGuard | — | resolveUserId, service.findOne |
| `PATCH /alimentacao/registros/:id` | [update](../../src/modules/alimentacao/registros/registros.controller.ts#L91) | SupabaseAuthGuard | — | resolveUserId, service.update |
| `DELETE /alimentacao/registros/:id` | [remove](../../src/modules/alimentacao/registros/registros.controller.ts#L114) | SupabaseAuthGuard | — | resolveUserId, service.remove |

## AuthController (5)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /auth/signup-proprietario` | [signupProprietario](../../src/modules/auth/auth.controller.ts#L22) | ThrottlerGuard | — | authFacade.registerProprietario |
| `POST /auth/signup-funcionario` | [signupFuncionario](../../src/modules/auth/auth.controller.ts#L73) | ThrottlerGuard, SupabaseAuthGuard, RolesGuard | PROPRIETARIO, GERENTE | authFacade.registerFuncionario |
| `POST /auth/signin` | [signIn](../../src/modules/auth/auth.controller.ts#L132) | ThrottlerGuard | — | authService.signIn |
| `POST /auth/refresh` | [refresh](../../src/modules/auth/auth.controller.ts#L145) | ThrottlerGuard | — | authService.refresh |
| `POST /auth/signout` | [signOut](../../src/modules/auth/auth.controller.ts#L157) | ThrottlerGuard, SupabaseAuthGuard | — | authService.signOut |

## DashboardController (4)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `GET /dashboard/lactacao/:id_propriedade` | [getLactacaoMetricas](../../src/modules/dashboard/dashboard.controller.ts#L17) | SupabaseAuthGuard, PropertyExistsGuard, DashboardPropertyAccessGuard | — | dashboardService.getLactacaoMetricas |
| `GET /dashboard/producao-mensal/:id_propriedade` | [getProducaoMensal](../../src/modules/dashboard/dashboard.controller.ts#L57) | SupabaseAuthGuard, PropertyExistsGuard, DashboardPropertyAccessGuard | — | dashboardService.getProducaoMensal |
| `GET /dashboard/reproducao/:id_propriedade` | [getReproducaoMetricas](../../src/modules/dashboard/dashboard.controller.ts#L97) | SupabaseAuthGuard, PropertyExistsGuard, DashboardPropertyAccessGuard | — | dashboardService.getReproducaoMetricas |
| `GET /dashboard/:id_propriedade` | [getStats](../../src/modules/dashboard/dashboard.controller.ts#L125) | SupabaseAuthGuard, PropertyExistsGuard, DashboardPropertyAccessGuard | — | dashboardService.getStats |

## DataIngestionController (8)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /propriedades/:propriedadeId/data-ingestion/bufalos` | [importBufalos](../../src/modules/data-ingestion/controllers/data-ingestion.controller.ts#L44) | SupabaseAuthGuard, RolesGuard | — | planilhaBufalos.importar |
| `GET /propriedades/:propriedadeId/data-ingestion/bufalos/export` | [exportBufalos](../../src/modules/data-ingestion/controllers/data-ingestion.controller.ts#L55) | SupabaseAuthGuard, RolesGuard | — | planilhaBufalos.exportar |
| `POST /propriedades/:propriedadeId/data-ingestion/leite` | [importLeite](../../src/modules/data-ingestion/controllers/data-ingestion.controller.ts#L65) | SupabaseAuthGuard, RolesGuard | — | logger.logApiRequest, service.importLeite |
| `GET /propriedades/:propriedadeId/data-ingestion/leite/export` | [exportLeite](../../src/modules/data-ingestion/controllers/data-ingestion.controller.ts#L113) | SupabaseAuthGuard, RolesGuard | — | logger.logApiRequest, mapper.buildExportFilters, service.exportLeite |
| `POST /propriedades/:propriedadeId/data-ingestion/pesagem` | [importPesagem](../../src/modules/data-ingestion/controllers/data-ingestion.controller.ts#L151) | SupabaseAuthGuard, RolesGuard | — | logger.logApiRequest, service.importPesagem |
| `GET /propriedades/:propriedadeId/data-ingestion/pesagem/export` | [exportPesagem](../../src/modules/data-ingestion/controllers/data-ingestion.controller.ts#L193) | SupabaseAuthGuard, RolesGuard | — | logger.logApiRequest, mapper.buildExportFilters, service.exportPesagem |
| `POST /propriedades/:propriedadeId/data-ingestion/reproducao` | [importReproducao](../../src/modules/data-ingestion/controllers/data-ingestion.controller.ts#L232) | SupabaseAuthGuard, RolesGuard | — | logger.logApiRequest, service.importReproducao |
| `GET /propriedades/:propriedadeId/data-ingestion/reproducao/export` | [exportReproducao](../../src/modules/data-ingestion/controllers/data-ingestion.controller.ts#L274) | SupabaseAuthGuard, RolesGuard | — | logger.logApiRequest, mapper.buildExportFilters, service.exportReproducao |

## DataIngestionJobController (1)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `GET /data-ingestion/jobs/:jobId` | [getJobStatus](../../src/modules/data-ingestion/controllers/data-ingestion.controller.ts#L325) | SupabaseAuthGuard | — | authHelper.getUserId, logger.logApiRequest, service.getJobStatus |

## EnderecoController (5)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /enderecos` | [create](../../src/modules/gestao-propriedade/endereco/endereco.controller.ts#L29) | SupabaseAuthGuard, RolesGuard | PROPRIETARIO, GERENTE | enderecoService.create |
| `GET /enderecos` | [findAll](../../src/modules/gestao-propriedade/endereco/endereco.controller.ts#L68) | SupabaseAuthGuard | — | enderecoService.findAllByUser |
| `GET /enderecos/:id` | [findOne](../../src/modules/gestao-propriedade/endereco/endereco.controller.ts#L79) | SupabaseAuthGuard | — | enderecoService.findOne |
| `PATCH /enderecos/:id` | [update](../../src/modules/gestao-propriedade/endereco/endereco.controller.ts#L92) | SupabaseAuthGuard, RolesGuard | PROPRIETARIO, GERENTE | enderecoService.update |
| `DELETE /enderecos/:id` | [remove](../../src/modules/gestao-propriedade/endereco/endereco.controller.ts#L108) | SupabaseAuthGuard, RolesGuard | PROPRIETARIO | enderecoService.remove |

## LoteController (5)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `GET /lotes/propriedade/:id_propriedade` | [findAllByPropriedade](../../src/modules/gestao-propriedade/lote/lote.controller.ts#L19) | SupabaseAuthGuard, RolesGuard | PROPRIETARIO | loteService.findAllByPropriedade |
| `POST /lotes` | [create](../../src/modules/gestao-propriedade/lote/lote.controller.ts#L31) | SupabaseAuthGuard, RolesGuard | PROPRIETARIO | loteService.create |
| `GET /lotes/:id` | [findOne](../../src/modules/gestao-propriedade/lote/lote.controller.ts#L42) | SupabaseAuthGuard, RolesGuard | PROPRIETARIO | loteService.findOne |
| `PATCH /lotes/:id` | [update](../../src/modules/gestao-propriedade/lote/lote.controller.ts#L51) | SupabaseAuthGuard, RolesGuard | PROPRIETARIO | loteService.update |
| `DELETE /lotes/:id` | [remove](../../src/modules/gestao-propriedade/lote/lote.controller.ts#L63) | SupabaseAuthGuard, RolesGuard | PROPRIETARIO | loteService.remove |

## PropriedadeController (5)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /propriedades` | [create](../../src/modules/gestao-propriedade/propriedade/propriedade.controller.ts#L18) | SupabaseAuthGuard, RolesGuard | PROPRIETARIO | propriedadeService.create |
| `GET /propriedades` | [findAll](../../src/modules/gestao-propriedade/propriedade/propriedade.controller.ts#L71) | SupabaseAuthGuard | — | propriedadeService.findAll |
| `GET /propriedades/:id` | [findOne](../../src/modules/gestao-propriedade/propriedade/propriedade.controller.ts#L79) | SupabaseAuthGuard | — | propriedadeService.findOne |
| `PATCH /propriedades/:id` | [update](../../src/modules/gestao-propriedade/propriedade/propriedade.controller.ts#L88) | SupabaseAuthGuard, RolesGuard | PROPRIETARIO | propriedadeService.update |
| `DELETE /propriedades/:id` | [remove](../../src/modules/gestao-propriedade/propriedade/propriedade.controller.ts#L99) | SupabaseAuthGuard, RolesGuard | PROPRIETARIO | propriedadeService.remove |

## LactacaoController (9)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /lactacao` | [create](../../src/modules/producao/lactacao/lactacao.controller.ts#L20) | SupabaseAuthGuard | — | logger.logApiRequest, service.create |
| `GET /lactacao` | [findAll](../../src/modules/producao/lactacao/lactacao.controller.ts#L46) | SupabaseAuthGuard | — | logger.logApiRequest, service.findAll |
| `GET /lactacao/propriedade/:id_propriedade` | [findByPropriedade](../../src/modules/producao/lactacao/lactacao.controller.ts#L59) | SupabaseAuthGuard | — | logger.logApiRequest, service.findByPropriedade |
| `GET /lactacao/propriedade/:id_propriedade/estatisticas` | [getEstatisticas](../../src/modules/producao/lactacao/lactacao.controller.ts#L77) | SupabaseAuthGuard | — | logger.logApiRequest, service.getEstatisticasPropriedade |
| `GET /lactacao/:id` | [findOne](../../src/modules/producao/lactacao/lactacao.controller.ts#L99) | SupabaseAuthGuard | — | logger.logApiRequest, service.findOne |
| `PATCH /lactacao/:id` | [update](../../src/modules/producao/lactacao/lactacao.controller.ts#L112) | SupabaseAuthGuard | — | logger.logApiRequest, service.update |
| `DELETE /lactacao/:id` | [remove](../../src/modules/producao/lactacao/lactacao.controller.ts#L126) | SupabaseAuthGuard | — | logger.logApiRequest, service.remove |
| `POST /lactacao/:id/restore` | [restore](../../src/modules/producao/lactacao/lactacao.controller.ts#L139) | SupabaseAuthGuard | — | logger.logApiRequest, service.restore |
| `GET /lactacao/deleted/all` | [findAllWithDeleted](../../src/modules/producao/lactacao/lactacao.controller.ts#L156) | SupabaseAuthGuard | — | logger.logApiRequest, service.findAllWithDeleted |

## LaticiniosController (8)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /laticinios` | [create](../../src/modules/producao/laticinios/laticinios.controller.ts#L19) | SupabaseAuthGuard | — | logger.logApiRequest, service.create |
| `GET /laticinios` | [findAll](../../src/modules/producao/laticinios/laticinios.controller.ts#L29) | SupabaseAuthGuard | — | logger.logApiRequest, service.findAll |
| `GET /laticinios/propriedade/:id_propriedade` | [findByPropriedade](../../src/modules/producao/laticinios/laticinios.controller.ts#L37) | SupabaseAuthGuard | — | logger.logApiRequest, service.findByPropriedade |
| `GET /laticinios/:id` | [findOne](../../src/modules/producao/laticinios/laticinios.controller.ts#L51) | SupabaseAuthGuard | — | logger.logApiRequest, service.findOne |
| `PATCH /laticinios/:id` | [update](../../src/modules/producao/laticinios/laticinios.controller.ts#L61) | SupabaseAuthGuard | — | logger.logApiRequest, service.update |
| `DELETE /laticinios/:id` | [remove](../../src/modules/producao/laticinios/laticinios.controller.ts#L72) | SupabaseAuthGuard | — | logger.logApiRequest, service.remove |
| `POST /laticinios/:id/restore` | [restore](../../src/modules/producao/laticinios/laticinios.controller.ts#L85) | SupabaseAuthGuard | — | logger.logApiRequest, service.restore |
| `GET /laticinios/deleted/all` | [findAllWithDeleted](../../src/modules/producao/laticinios/laticinios.controller.ts#L99) | SupabaseAuthGuard | — | logger.logApiRequest, service.findAllWithDeleted |

## OrdenhaController (11)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /ordenhas` | [create](../../src/modules/producao/ordenha/ordenha.controller.ts#L19) | SupabaseAuthGuard | — | logger.logApiRequest, service.create |
| `GET /ordenhas` | [findAll](../../src/modules/producao/ordenha/ordenha.controller.ts#L43) | SupabaseAuthGuard | — | logger.logApiRequest, service.findAll |
| `GET /ordenhas/bufala/:id_bufala` | [findAllByBufala](../../src/modules/producao/ordenha/ordenha.controller.ts#L61) | SupabaseAuthGuard | — | logger.logApiRequest, service.findAllByBufala |
| `GET /ordenhas/ciclo/:id_ciclo_lactacao` | [findAllByCiclo](../../src/modules/producao/ordenha/ordenha.controller.ts#L79) | SupabaseAuthGuard | — | logger.logApiRequest, service.findAllByCiclo |
| `GET /ordenhas/:id` | [findOne](../../src/modules/producao/ordenha/ordenha.controller.ts#L103) | SupabaseAuthGuard | — | logger.logApiRequest, service.findOne |
| `PATCH /ordenhas/:id` | [update](../../src/modules/producao/ordenha/ordenha.controller.ts#L115) | SupabaseAuthGuard | — | logger.logApiRequest, service.update |
| `DELETE /ordenhas/:id` | [remove](../../src/modules/producao/ordenha/ordenha.controller.ts#L127) | SupabaseAuthGuard | — | logger.logApiRequest, service.remove |
| `POST /ordenhas/:id/restore` | [restore](../../src/modules/producao/ordenha/ordenha.controller.ts#L139) | SupabaseAuthGuard | — | logger.logApiRequest, service.restore |
| `GET /ordenhas/deleted/all` | [findAllWithDeleted](../../src/modules/producao/ordenha/ordenha.controller.ts#L157) | SupabaseAuthGuard | — | logger.logApiRequest, service.findAllWithDeleted |
| `GET /ordenhas/femeas/em-lactacao/:id_propriedade` | [getFemeasEmLactacao](../../src/modules/producao/ordenha/ordenha.controller.ts#L168) | SupabaseAuthGuard | — | logger.logApiRequest, service.findFemeasEmLactacao |
| `GET /ordenhas/bufala/:id/resumo-producao` | [getResumoProducaoBufala](../../src/modules/producao/ordenha/ordenha.controller.ts#L194) | SupabaseAuthGuard | — | logger.logApiRequest, service.getResumoProducaoBufala |

## PredicaoProducaoController (1)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `GET /producao/previsao-ciclo/:id_bufala` | [prever](../../src/modules/producao/analise-producao/analise-producao.controller.ts) | SupabaseAuthGuard | — | RLS do animal e do ciclo, com escopo de propriedade na IA |

## ProducaoDiariaController (8)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /producao-diaria` | [create](../../src/modules/producao/producao-diaria/producao-diaria.controller.ts#L20) | SupabaseAuthGuard | — | logger.logApiRequest, service.create |
| `GET /producao-diaria` | [findAll](../../src/modules/producao/producao-diaria/producao-diaria.controller.ts#L48) | SupabaseAuthGuard | — | logger.logApiRequest, service.findAll |
| `GET /producao-diaria/propriedade/:id_propriedade` | [findByPropriedade](../../src/modules/producao/producao-diaria/producao-diaria.controller.ts#L61) | SupabaseAuthGuard | — | logger.logApiRequest, service.findByPropriedade |
| `GET /producao-diaria/:id` | [findOne](../../src/modules/producao/producao-diaria/producao-diaria.controller.ts#L84) | SupabaseAuthGuard | — | logger.logApiRequest, service.findOne |
| `PATCH /producao-diaria/:id` | [update](../../src/modules/producao/producao-diaria/producao-diaria.controller.ts#L97) | SupabaseAuthGuard | — | logger.logApiRequest, service.update |
| `DELETE /producao-diaria/:id` | [remove](../../src/modules/producao/producao-diaria/producao-diaria.controller.ts#L111) | SupabaseAuthGuard | — | logger.logApiRequest, service.remove |
| `POST /producao-diaria/:id/restore` | [restore](../../src/modules/producao/producao-diaria/producao-diaria.controller.ts#L124) | SupabaseAuthGuard | — | logger.logApiRequest, service.restore |
| `GET /producao-diaria/deleted/all` | [findAllWithDeleted](../../src/modules/producao/producao-diaria/producao-diaria.controller.ts#L142) | SupabaseAuthGuard | — | logger.logApiRequest, service.findAllWithDeleted |

## RetiradaController (8)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /retiradas` | [create](../../src/modules/producao/retirada/retirada.controller.ts#L20) | SupabaseAuthGuard | — | logger.logApiRequest, service.create |
| `GET /retiradas` | [findAll](../../src/modules/producao/retirada/retirada.controller.ts#L50) | SupabaseAuthGuard | — | logger.logApiRequest, service.findAll |
| `GET /retiradas/propriedade/:id_propriedade` | [findByPropriedade](../../src/modules/producao/retirada/retirada.controller.ts#L63) | SupabaseAuthGuard | — | logger.logApiRequest, service.findByPropriedade |
| `GET /retiradas/:id` | [findOne](../../src/modules/producao/retirada/retirada.controller.ts#L95) | SupabaseAuthGuard | — | logger.logApiRequest, service.findOne |
| `PATCH /retiradas/:id` | [update](../../src/modules/producao/retirada/retirada.controller.ts#L108) | SupabaseAuthGuard | — | logger.logApiRequest, service.update |
| `DELETE /retiradas/:id` | [remove](../../src/modules/producao/retirada/retirada.controller.ts#L122) | SupabaseAuthGuard | — | logger.logApiRequest, service.remove |
| `POST /retiradas/:id/restore` | [restore](../../src/modules/producao/retirada/retirada.controller.ts#L135) | SupabaseAuthGuard | — | logger.logApiRequest, service.restore |
| `GET /retiradas/deleted/all` | [findAllWithDeleted](../../src/modules/producao/retirada/retirada.controller.ts#L152) | SupabaseAuthGuard | — | logger.logApiRequest, service.findAllWithDeleted |

## BufaloController (28)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /bufalos` | [create](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L63) | SupabaseAuthGuard, PropertyExistsGuard | — | logger.logApiRequest, bufaloService.create |
| `GET /bufalos` | [findAll](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L78) | SupabaseAuthGuard, PropertyExistsGuard | — | logger.logApiRequest, bufaloService.findAll |
| `GET /bufalos/categoria/:categoria` | [findByCategoria](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L96) | SupabaseAuthGuard, PropertyExistsGuard | — | bufaloService.findByCategoria |
| `GET /bufalos/propriedade/:id_propriedade` | [findByPropriedade](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L104) | SupabaseAuthGuard, PropertyExistsGuard | — | bufaloService.findByPropriedade |
| `GET /bufalos/microchip/:microchip` | [findByMicrochip](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L119) | SupabaseAuthGuard, PropertyExistsGuard | — | bufaloService.findByMicrochip |
| `GET /bufalos/grupo/:id_grupo` | [findByGrupo](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L129) | SupabaseAuthGuard, PropertyExistsGuard | — | logger.logApiRequest, bufaloService.findByGrupo |
| `GET /bufalos/filtro/raca/:id_raca/propriedade/:id_propriedade` | [findByRaca](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L151) | SupabaseAuthGuard, PropertyExistsGuard | — | bufaloService.findByRaca |
| `GET /bufalos/filtro/raca/:id_raca/propriedade/:id_propriedade/brinco/:brinco` | [findByRacaAndBrinco](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L172) | SupabaseAuthGuard, PropertyExistsGuard | — | bufaloService.findByRacaAndBrinco |
| `GET /bufalos/filtro/propriedade/:id_propriedade/avancado` | [findByFiltros](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L200) | SupabaseAuthGuard, PropertyExistsGuard | — | bufaloService.findByFiltros |
| `GET /bufalos/filtro/sexo/:sexo/propriedade/:id_propriedade` | [findBySexo](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L235) | SupabaseAuthGuard, PropertyExistsGuard | — | bufaloService.findBySexo |
| `GET /bufalos/filtro/sexo/:sexo/propriedade/:id_propriedade/brinco/:brinco` | [findBySexoAndBrinco](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L254) | SupabaseAuthGuard, PropertyExistsGuard | — | bufaloService.findBySexoAndBrinco |
| `GET /bufalos/filtro/sexo/:sexo/propriedade/:id_propriedade/status/:status` | [findBySexoAndStatus](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L275) | SupabaseAuthGuard, PropertyExistsGuard | — | bufaloService.findBySexoAndStatus |
| `GET /bufalos/filtro/maturidade/:nivel_maturidade/propriedade/:id_propriedade` | [findByMaturidade](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L299) | SupabaseAuthGuard, PropertyExistsGuard | — | bufaloService.findByMaturidade |
| `GET /bufalos/filtro/maturidade/:nivel_maturidade/propriedade/:id_propriedade/brinco/:brinco` | [findByMaturidadeAndBrinco](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L322) | SupabaseAuthGuard, PropertyExistsGuard | — | bufaloService.findByMaturidadeAndBrinco |
| `GET /bufalos/filtro/maturidade/:nivel_maturidade/propriedade/:id_propriedade/status/:status` | [findByMaturidadeAndStatus](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L347) | SupabaseAuthGuard, PropertyExistsGuard | — | bufaloService.findByMaturidadeAndStatus |
| `GET /bufalos/filtro/raca/:id_raca/propriedade/:id_propriedade/status/:status` | [findByRacaAndStatus](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L375) | SupabaseAuthGuard, PropertyExistsGuard | — | bufaloService.findByRacaAndStatus |
| `GET /bufalos/filtro/status/:status/propriedade/:id_propriedade` | [findByStatus](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L399) | SupabaseAuthGuard, PropertyExistsGuard | — | bufaloService.findByStatus |
| `GET /bufalos/filtro/status/:status/propriedade/:id_propriedade/brinco/:brinco` | [findByStatusAndBrinco](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L419) | SupabaseAuthGuard, PropertyExistsGuard | — | bufaloService.findByStatusAndBrinco |
| `GET /bufalos/:id` | [findOne](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L441) | SupabaseAuthGuard, PropertyExistsGuard | — | bufaloService.findOne |
| `PATCH /bufalos/grupo/mover` | [updateGrupo](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L451) | SupabaseAuthGuard, PropertyExistsGuard | — | logger.log, bufaloService.updateGrupo, logger.log, logger.error |
| `PATCH /bufalos/:id` | [update](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L512) | SupabaseAuthGuard, PropertyExistsGuard | — | bufaloService.update |
| `POST /bufalos/:id/inativar` | [inativar](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L527) | SupabaseAuthGuard, PropertyExistsGuard | — | logger.logApiRequest, bufaloService.inativar |
| `POST /bufalos/:id/reativar` | [reativar](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L616) | SupabaseAuthGuard, PropertyExistsGuard | — | logger.logApiRequest, bufaloService.reativar |
| `DELETE /bufalos/:id` | [remove](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L702) | SupabaseAuthGuard, PropertyExistsGuard | — | bufaloService.remove |
| `POST /bufalos/:id/restore` | [restore](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L718) | SupabaseAuthGuard, PropertyExistsGuard | — | logger.logApiRequest, bufaloService.restore |
| `GET /bufalos/deleted/all` | [findAllWithDeleted](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L736) | SupabaseAuthGuard, PropertyExistsGuard | — | logger.logApiRequest, bufaloService.findAllWithDeleted |
| `POST /bufalos/processar-categoria/:id` | [processarCategoria](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L752) | SupabaseAuthGuard, PropertyExistsGuard | — | bufaloService.findOne, bufaloService.processarCategoriaABCB, bufaloService.findOne |
| `POST /bufalos/processar-categoria/propriedade/:id_propriedade` | [processarCategoriaPropriedade](../../src/modules/rebanho/bufalo/bufalo.controller.ts#L799) | SupabaseAuthGuard, PropertyExistsGuard | — | logger.log, bufaloService.processarCategoriaPropriedade, logger.log, logger.error |

## GrupoController (8)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `GET /grupos` | [findAll](../../src/modules/rebanho/grupo/grupo.controller.ts#L21) | SupabaseAuthGuard | — | logger.logApiRequest, grupoService.findAll |
| `GET /grupos/propriedade/:id_propriedade` | [findByPropriedade](../../src/modules/rebanho/grupo/grupo.controller.ts#L33) | SupabaseAuthGuard, PropertyExistsGuard | — | logger.logApiRequest, grupoService.findByPropriedade |
| `GET /grupos/:id` | [findOne](../../src/modules/rebanho/grupo/grupo.controller.ts#L49) | SupabaseAuthGuard | — | logger.logApiRequest, grupoService.findOne |
| `POST /grupos` | [create](../../src/modules/rebanho/grupo/grupo.controller.ts#L63) | SupabaseAuthGuard | — | logger.logApiRequest, grupoService.create |
| `PATCH /grupos/:id` | [update](../../src/modules/rebanho/grupo/grupo.controller.ts#L76) | SupabaseAuthGuard | — | logger.logApiRequest, grupoService.update |
| `DELETE /grupos/:id` | [remove](../../src/modules/rebanho/grupo/grupo.controller.ts#L91) | SupabaseAuthGuard | — | logger.logApiRequest, grupoService.remove |
| `POST /grupos/:id/restore` | [restore](../../src/modules/rebanho/grupo/grupo.controller.ts#L105) | SupabaseAuthGuard | — | logger.logApiRequest, grupoService.restore |
| `GET /grupos/deleted/all` | [findAllWithDeleted](../../src/modules/rebanho/grupo/grupo.controller.ts#L119) | SupabaseAuthGuard | — | logger.logApiRequest, grupoService.findAllWithDeleted |

## MovLoteController (8)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /mov-lote` | [create](../../src/modules/rebanho/mov-lote/mov-lote.controller.ts#L21) | SupabaseAuthGuard | — | logger.logApiRequest, service.create |
| `GET /mov-lote` | [findAll](../../src/modules/rebanho/mov-lote/mov-lote.controller.ts#L38) | SupabaseAuthGuard | — | logger.logApiRequest, service.findAll |
| `GET /mov-lote/propriedade/:id_propriedade` | [findByPropriedade](../../src/modules/rebanho/mov-lote/mov-lote.controller.ts#L49) | SupabaseAuthGuard, PropertyExistsGuard | — | logger.logApiRequest, service.findByPropriedade |
| `GET /mov-lote/:id` | [findOne](../../src/modules/rebanho/mov-lote/mov-lote.controller.ts#L65) | SupabaseAuthGuard | — | service.findOne |
| `PATCH /mov-lote/:id` | [update](../../src/modules/rebanho/mov-lote/mov-lote.controller.ts#L74) | SupabaseAuthGuard | — | service.update |
| `DELETE /mov-lote/:id` | [remove](../../src/modules/rebanho/mov-lote/mov-lote.controller.ts#L83) | SupabaseAuthGuard | — | service.remove |
| `GET /mov-lote/historico/grupo/:id_grupo` | [findHistoricoGrupo](../../src/modules/rebanho/mov-lote/mov-lote.controller.ts#L93) | SupabaseAuthGuard | — | service.findHistoricoByGrupo |
| `GET /mov-lote/status/grupo/:id_grupo` | [findStatusAtual](../../src/modules/rebanho/mov-lote/mov-lote.controller.ts#L104) | SupabaseAuthGuard | — | service.findStatusAtual |

## RacaController (5)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `GET /racas` | [findAll](../../src/modules/rebanho/raca/raca.controller.ts#L19) | SupabaseAuthGuard | — | logger.logApiRequest, racaService.findAll |
| `GET /racas/:id` | [findOne](../../src/modules/rebanho/raca/raca.controller.ts#L33) | SupabaseAuthGuard | — | logger.logApiRequest, racaService.findOne |
| `POST /racas` | [create](../../src/modules/rebanho/raca/raca.controller.ts#L49) | SupabaseAuthGuard | — | logger.logApiRequest, racaService.create |
| `PATCH /racas/:id` | [update](../../src/modules/rebanho/raca/raca.controller.ts#L62) | SupabaseAuthGuard | — | logger.logApiRequest, racaService.update |
| `DELETE /racas/:id` | [remove](../../src/modules/rebanho/raca/raca.controller.ts#L77) | SupabaseAuthGuard | — | logger.logApiRequest, racaService.remove |

## CoberturaController (12)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /cobertura` | [create](../../src/modules/reproducao/cobertura/cobertura.controller.ts#L23) | SupabaseAuthGuard | — | service.create |
| `GET /cobertura` | [findAll](../../src/modules/reproducao/cobertura/cobertura.controller.ts#L32) | SupabaseAuthGuard | — | service.findAll |
| `GET /cobertura/propriedade/:id_propriedade` | [findByPropriedade](../../src/modules/reproducao/cobertura/cobertura.controller.ts#L41) | SupabaseAuthGuard | — | service.findByPropriedade |
| `GET /cobertura/:id` | [findOne](../../src/modules/reproducao/cobertura/cobertura.controller.ts#L51) | SupabaseAuthGuard | — | service.findOne |
| `PATCH /cobertura/:id` | [update](../../src/modules/reproducao/cobertura/cobertura.controller.ts#L60) | SupabaseAuthGuard | — | service.update |
| `DELETE /cobertura/:id` | [remove](../../src/modules/reproducao/cobertura/cobertura.controller.ts#L70) | SupabaseAuthGuard | — | service.remove |
| `POST /cobertura/:id/restore` | [restore](../../src/modules/reproducao/cobertura/cobertura.controller.ts#L82) | SupabaseAuthGuard | — | service.restore |
| `GET /cobertura/deleted/all` | [findAllWithDeleted](../../src/modules/reproducao/cobertura/cobertura.controller.ts#L94) | SupabaseAuthGuard | — | service.findAllWithDeleted |
| `GET /cobertura/femeas/disponiveis-reproducao/:id_propriedade` | [getFemeasDisponiveisReproducao](../../src/modules/reproducao/cobertura/cobertura.controller.ts#L104) | SupabaseAuthGuard | — | service.findFemeasDisponiveisReproducao |
| `PATCH /cobertura/:id/registrar-parto` | [registrarParto](../../src/modules/reproducao/cobertura/cobertura.controller.ts#L126) | SupabaseAuthGuard | — | service.registrarParto |
| `GET /cobertura/recomendacoes/femeas/:id_propriedade` | [getRecomendacoesFemeas](../../src/modules/reproducao/cobertura/cobertura.controller.ts#L148) | SupabaseAuthGuard | — | service.findRecomendacoesFemeas |
| `GET /cobertura/recomendacoes/machos/:id_propriedade` | [getRecomendacoesMachos](../../src/modules/reproducao/cobertura/cobertura.controller.ts#L180) | SupabaseAuthGuard | — | service.findRecomendacoesMachos |

## ResumoReprodutivoController (1)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `GET /reproducao/bufalo/:id/resumo` | [getResumo](../../src/modules/reproducao/cobertura/controllers/resumo-reprodutivo.controller.ts#L24) | SupabaseAuthGuard | — | resumoService.getResumo |

## GenealogiaController (3)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `GET /reproducao/genealogia/:id` | [findGenealogia](../../src/modules/reproducao/genealogia/genealogia.controller.ts#L20) | SupabaseAuthGuard | — | genealogiaService.buildTree |
| `GET /reproducao/genealogia/:id/analise` | [analisarConsanguinidade](../../src/modules/reproducao/genealogia/genealogia.controller.ts#L36) | SupabaseAuthGuard | — | genealogiaService.buildTree, genealogiaIAService.analisarGenealogiaCompleta |
| `GET /reproducao/genealogia/machos-compativeis/:femeaId` | [encontrarMachosCompativeis](../../src/modules/reproducao/genealogia/genealogia.controller.ts#L53) | SupabaseAuthGuard | — | genealogiaService.buildTree, genealogiaIAService.encontrarMachosCompativeis |

## MaterialGeneticoController (8)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /material-genetico` | [create](../../src/modules/reproducao/material-genetico/material-genetico.controller.ts#L16) | SupabaseAuthGuard | — | service.create |
| `GET /material-genetico` | [findAll](../../src/modules/reproducao/material-genetico/material-genetico.controller.ts#L25) | SupabaseAuthGuard | — | service.findAll |
| `GET /material-genetico/propriedade/:id_propriedade` | [findByPropriedade](../../src/modules/reproducao/material-genetico/material-genetico.controller.ts#L34) | SupabaseAuthGuard | — | service.findByPropriedade |
| `GET /material-genetico/:id` | [findOne](../../src/modules/reproducao/material-genetico/material-genetico.controller.ts#L44) | SupabaseAuthGuard | — | service.findOne |
| `PATCH /material-genetico/:id` | [update](../../src/modules/reproducao/material-genetico/material-genetico.controller.ts#L53) | SupabaseAuthGuard | — | service.update |
| `DELETE /material-genetico/:id` | [remove](../../src/modules/reproducao/material-genetico/material-genetico.controller.ts#L63) | SupabaseAuthGuard | — | service.remove |
| `POST /material-genetico/:id/restore` | [restore](../../src/modules/reproducao/material-genetico/material-genetico.controller.ts#L75) | SupabaseAuthGuard | — | service.restore |
| `GET /material-genetico/deleted/all` | [findAllWithDeleted](../../src/modules/reproducao/material-genetico/material-genetico.controller.ts#L88) | SupabaseAuthGuard | — | service.findAllWithDeleted |

## SimulacaoController (2)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /reproducao/simulacao` | [preverPotencial](../../src/modules/reproducao/simulacao/simulacao.controller.ts#L15) | SupabaseAuthGuard | — | simulacaoService.preverPotencial |
| `GET /reproducao/simulacao/machos-compativeis/:id_femea` | [encontrarMachosCompativeis](../../src/modules/reproducao/simulacao/simulacao.controller.ts#L23) | SupabaseAuthGuard | — | simulacaoService.encontrarMachosCompativeis |

## DadosSanitariosController (12)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /dados-sanitarios` | [create](../../src/modules/saude-zootecnia/dados-sanitarios/dados-sanitarios.controller.ts#L25) | SupabaseAuthGuard | — | service.create |
| `GET /dados-sanitarios/doencas/sugestoes` | [getSugestoesDoencas](../../src/modules/saude-zootecnia/dados-sanitarios/dados-sanitarios.controller.ts#L43) | SupabaseAuthGuard | — | service.getSugestoesDoencas |
| `GET /dados-sanitarios` | [findAll](../../src/modules/saude-zootecnia/dados-sanitarios/dados-sanitarios.controller.ts#L76) | SupabaseAuthGuard | — | service.findAll, resolveUserId |
| `GET /dados-sanitarios/bufalo/:id_bufalo` | [findByBufalo](../../src/modules/saude-zootecnia/dados-sanitarios/dados-sanitarios.controller.ts#L88) | SupabaseAuthGuard | — | service.findByBufalo, resolveUserId |
| `GET /dados-sanitarios/propriedade/:id_propriedade` | [findByPropriedade](../../src/modules/saude-zootecnia/dados-sanitarios/dados-sanitarios.controller.ts#L102) | SupabaseAuthGuard, PropertyExistsGuard | — | resolveUserId, service.findByPropriedade |
| `GET /dados-sanitarios/propriedade/:id_propriedade/frequencia-doencas` | [getFrequenciaDoencas](../../src/modules/saude-zootecnia/dados-sanitarios/dados-sanitarios.controller.ts#L122) | SupabaseAuthGuard, PropertyExistsGuard | — | resolveUserId, service.getFrequenciaDoencas |
| `GET /dados-sanitarios/:id` | [findOne](../../src/modules/saude-zootecnia/dados-sanitarios/dados-sanitarios.controller.ts#L175) | SupabaseAuthGuard | — | service.findOne, resolveUserId |
| `POST /dados-sanitarios/migrar-doencas` | [migrarDoencas](../../src/modules/saude-zootecnia/dados-sanitarios/dados-sanitarios.controller.ts#L184) | SupabaseAuthGuard | — | — |
| `PATCH /dados-sanitarios/:id` | [update](../../src/modules/saude-zootecnia/dados-sanitarios/dados-sanitarios.controller.ts#L221) | SupabaseAuthGuard | — | service.update, resolveUserId |
| `DELETE /dados-sanitarios/:id` | [remove](../../src/modules/saude-zootecnia/dados-sanitarios/dados-sanitarios.controller.ts#L230) | SupabaseAuthGuard | — | service.remove, resolveUserId |
| `POST /dados-sanitarios/:id/restore` | [restore](../../src/modules/saude-zootecnia/dados-sanitarios/dados-sanitarios.controller.ts#L242) | SupabaseAuthGuard | — | service.restore, resolveUserId |
| `GET /dados-sanitarios/deleted/all` | [findAllWithDeleted](../../src/modules/saude-zootecnia/dados-sanitarios/dados-sanitarios.controller.ts#L255) | SupabaseAuthGuard | — | service.findAllWithDeleted, resolveUserId |

## DadosZootecnicosController (8)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /dados-zootecnicos/bufalo/:id_bufalo` | [create](../../src/modules/saude-zootecnia/dados-zootecnicos/dados-zootecnicos.controller.ts#L27) | SupabaseAuthGuard | — | service.create |
| `GET /dados-zootecnicos/bufalo/:id_bufalo` | [findAllByBufalo](../../src/modules/saude-zootecnia/dados-zootecnicos/dados-zootecnicos.controller.ts#L46) | SupabaseAuthGuard | — | service.findAllByBufalo |
| `GET /dados-zootecnicos/propriedade/:id_propriedade` | [findAllByPropriedade](../../src/modules/saude-zootecnia/dados-zootecnicos/dados-zootecnicos.controller.ts#L59) | SupabaseAuthGuard, PropertyExistsGuard | — | resolveUserId, service.findAllByPropriedade |
| `GET /dados-zootecnicos/:id_zootec` | [findOne](../../src/modules/saude-zootecnia/dados-zootecnicos/dados-zootecnicos.controller.ts#L80) | SupabaseAuthGuard | — | service.findOne |
| `PATCH /dados-zootecnicos/:id_zootec` | [update](../../src/modules/saude-zootecnia/dados-zootecnicos/dados-zootecnicos.controller.ts#L92) | SupabaseAuthGuard | — | service.update |
| `DELETE /dados-zootecnicos/:id_zootec` | [remove](../../src/modules/saude-zootecnia/dados-zootecnicos/dados-zootecnicos.controller.ts#L101) | SupabaseAuthGuard | — | service.remove |
| `POST /dados-zootecnicos/:id_zootec/restore` | [restore](../../src/modules/saude-zootecnia/dados-zootecnicos/dados-zootecnicos.controller.ts#L113) | SupabaseAuthGuard | — | service.restore |
| `GET /dados-zootecnicos/deleted/all` | [findAllWithDeleted](../../src/modules/saude-zootecnia/dados-zootecnicos/dados-zootecnicos.controller.ts#L126) | SupabaseAuthGuard | — | service.findAllWithDeleted |

## MedicamentosController (8)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /medicamentos` | [create](../../src/modules/saude-zootecnia/medicamentos/medicamentos.controller.ts#L24) | SupabaseAuthGuard | — | service.create |
| `GET /medicamentos` | [findAll](../../src/modules/saude-zootecnia/medicamentos/medicamentos.controller.ts#L31) | SupabaseAuthGuard | — | service.findAll |
| `GET /medicamentos/propriedade/:id_propriedade` | [findByPropriedade](../../src/modules/saude-zootecnia/medicamentos/medicamentos.controller.ts#L38) | SupabaseAuthGuard, PropertyExistsGuard | — | resolveUserId, service.findByPropriedade |
| `GET /medicamentos/:id` | [findOne](../../src/modules/saude-zootecnia/medicamentos/medicamentos.controller.ts#L48) | SupabaseAuthGuard | — | service.findOne |
| `PATCH /medicamentos/:id` | [update](../../src/modules/saude-zootecnia/medicamentos/medicamentos.controller.ts#L57) | SupabaseAuthGuard | — | service.update |
| `DELETE /medicamentos/:id` | [remove](../../src/modules/saude-zootecnia/medicamentos/medicamentos.controller.ts#L66) | SupabaseAuthGuard | — | service.remove |
| `POST /medicamentos/:id/restore` | [restore](../../src/modules/saude-zootecnia/medicamentos/medicamentos.controller.ts#L78) | SupabaseAuthGuard | — | service.restore |
| `GET /medicamentos/deleted/all` | [findAllWithDeleted](../../src/modules/saude-zootecnia/medicamentos/medicamentos.controller.ts#L91) | SupabaseAuthGuard | — | service.findAllWithDeleted |

## VacinacaoController (8)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `POST /vacinacao/bufalo/:id_bufalo` | [create](../../src/modules/saude-zootecnia/vacinacao/vacinacao.controller.ts#L17) | SupabaseAuthGuard | — | service.create |
| `GET /vacinacao/bufalo/:id_bufalo` | [findAllByBufalo](../../src/modules/saude-zootecnia/vacinacao/vacinacao.controller.ts#L26) | SupabaseAuthGuard | — | service.findAllByBufalo |
| `GET /vacinacao/bufalo/:id_bufalo/vacinas` | [findVacinasByBufalo](../../src/modules/saude-zootecnia/vacinacao/vacinacao.controller.ts#L37) | SupabaseAuthGuard | — | service.findVacinasByBufaloId |
| `GET /vacinacao/:id` | [findOne](../../src/modules/saude-zootecnia/vacinacao/vacinacao.controller.ts#L48) | SupabaseAuthGuard | — | service.findOne |
| `PATCH /vacinacao/:id` | [update](../../src/modules/saude-zootecnia/vacinacao/vacinacao.controller.ts#L57) | SupabaseAuthGuard | — | service.update |
| `DELETE /vacinacao/:id` | [remove](../../src/modules/saude-zootecnia/vacinacao/vacinacao.controller.ts#L66) | SupabaseAuthGuard | — | service.remove |
| `POST /vacinacao/:id/restore` | [restore](../../src/modules/saude-zootecnia/vacinacao/vacinacao.controller.ts#L78) | SupabaseAuthGuard | — | service.restore |
| `GET /vacinacao/deleted/all` | [findAllWithDeleted](../../src/modules/saude-zootecnia/vacinacao/vacinacao.controller.ts#L91) | SupabaseAuthGuard | — | service.findAllWithDeleted |

## SyncController (26)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `GET /sync/bufalos` | [getBufalos](../../src/modules/sync/sync.controller.ts#L15) | SupabaseAuthGuard | — | syncService.getBufalos |
| `GET /sync/lactacao/ciclos` | [getCiclosLactacao](../../src/modules/sync/sync.controller.ts#L21) | SupabaseAuthGuard | — | syncService.getCiclosLactacao |
| `GET /sync/sanitario/eventos` | [getEventosSanitarios](../../src/modules/sync/sync.controller.ts#L27) | SupabaseAuthGuard | — | syncService.getEventosSanitarios |
| `GET /sync/reproducao` | [getReproducao](../../src/modules/sync/sync.controller.ts#L33) | SupabaseAuthGuard | — | syncService.getReproducao |
| `GET /sync/ordenha` | [getOrdenha](../../src/modules/sync/sync.controller.ts#L39) | SupabaseAuthGuard | — | syncService.getOrdenha |
| `GET /sync/zootecnico/pesagens` | [getPesagens](../../src/modules/sync/sync.controller.ts#L45) | SupabaseAuthGuard | — | syncService.getPesagens |
| `GET /sync/grupos` | [getGrupos](../../src/modules/sync/sync.controller.ts#L51) | SupabaseAuthGuard | — | syncService.getGrupos |
| `GET /sync/lotes` | [getLotes](../../src/modules/sync/sync.controller.ts#L57) | SupabaseAuthGuard | — | syncService.getLotes |
| `GET /sync/alertas` | [getAlertas](../../src/modules/sync/sync.controller.ts#L63) | SupabaseAuthGuard | — | syncService.getAlertas |
| `GET /sync/racas` | [getRacas](../../src/modules/sync/sync.controller.ts#L69) | SupabaseAuthGuard | — | syncService.getRacas |
| `GET /sync/medicacoes` | [getMedicacoes](../../src/modules/sync/sync.controller.ts#L75) | SupabaseAuthGuard | — | syncService.getMedicacoes |
| `GET /sync/material-genetico` | [getMaterialGenetico](../../src/modules/sync/sync.controller.ts#L81) | SupabaseAuthGuard | — | syncService.getMaterialGenetico |
| `GET /sync/:id_propriedade/bufalos` | [syncBufalos](../../src/modules/sync/sync.controller.ts#L87) | SupabaseAuthGuard | — | syncService.syncBufalos |
| `GET /sync/:id_propriedade/lactacao` | [syncLactacao](../../src/modules/sync/sync.controller.ts#L93) | SupabaseAuthGuard | — | syncService.syncLactacao |
| `GET /sync/:id_propriedade/grupos` | [syncGrupos](../../src/modules/sync/sync.controller.ts#L99) | SupabaseAuthGuard | — | syncService.syncGrupos |
| `GET /sync/:id_propriedade/racas` | [syncRacas](../../src/modules/sync/sync.controller.ts#L105) | SupabaseAuthGuard | — | syncService.syncRacas |
| `GET /sync/:id_propriedade/dados-zootecnicos` | [syncDadosZootecnicos](../../src/modules/sync/sync.controller.ts#L111) | SupabaseAuthGuard | — | syncService.syncDadosZootecnicos |
| `GET /sync/:id_propriedade/medicamentos` | [syncMedicamentos](../../src/modules/sync/sync.controller.ts#L117) | SupabaseAuthGuard | — | syncService.syncMedicamentos |
| `GET /sync/:id_propriedade/dados-sanitarios` | [syncDadosSanitarios](../../src/modules/sync/sync.controller.ts#L123) | SupabaseAuthGuard | — | syncService.syncDadosSanitarios |
| `GET /sync/:id_propriedade/alertas` | [syncAlertas](../../src/modules/sync/sync.controller.ts#L129) | SupabaseAuthGuard | — | syncService.syncAlertas |
| `GET /sync/:id_propriedade/coberturas` | [syncCoberturas](../../src/modules/sync/sync.controller.ts#L135) | SupabaseAuthGuard | — | syncService.syncCoberturas |
| `GET /sync/:id_propriedade/material-genetico` | [syncMaterialGenetico](../../src/modules/sync/sync.controller.ts#L141) | SupabaseAuthGuard | — | syncService.syncMaterialGenetico |
| `GET /sync/:id_propriedade/dashboard/lactacao` | [syncDashboardLactacao](../../src/modules/sync/sync.controller.ts#L147) | SupabaseAuthGuard | — | syncService.syncDashboardLactacao |
| `GET /sync/:id_propriedade/dashboard/producao-mensal` | [syncDashboardProducaoMensal](../../src/modules/sync/sync.controller.ts#L153) | SupabaseAuthGuard | — | syncService.syncDashboardProducaoMensal |
| `GET /sync/:id_propriedade/dashboard/reproducao` | [syncDashboardReproducao](../../src/modules/sync/sync.controller.ts#L159) | SupabaseAuthGuard | — | syncService.syncDashboardReproducao |
| `GET /sync/:id_propriedade/dashboard` | [syncDashboard](../../src/modules/sync/sync.controller.ts#L165) | SupabaseAuthGuard | — | syncService.syncDashboard |

## UsuarioController (9)

| Operação | Método | Guards | Cargos declarados | Chamadas diretas |
|---|---|---|---|---|
| `GET /usuarios/me` | [findMyProfile](../../src/modules/usuario/controller/usuario.controller.ts#L24) | SupabaseAuthGuard | — | usuarioService.findOneByEmail |
| `GET /usuarios` | [findAll](../../src/modules/usuario/controller/usuario.controller.ts#L35) | SupabaseAuthGuard, RolesGuard | PROPRIETARIO, GERENTE | usuarioService.findAll |
| `GET /usuarios/funcionarios` | [listarMeusFuncionarios](../../src/modules/usuario/controller/usuario.controller.ts#L53) | SupabaseAuthGuard, RolesGuard | PROPRIETARIO, GERENTE | funcionarioService.listarMeusFuncionarios |
| `GET /usuarios/funcionarios/propriedade/:idPropriedade` | [listarFuncionariosPorPropriedade](../../src/modules/usuario/controller/usuario.controller.ts#L65) | SupabaseAuthGuard | — | funcionarioService.listarFuncionariosPorPropriedade |
| `DELETE /usuarios/funcionarios/:idUsuario/propriedade/:idPropriedade` | [desvincularFuncionario](../../src/modules/usuario/controller/usuario.controller.ts#L76) | SupabaseAuthGuard, RolesGuard | PROPRIETARIO, GERENTE | funcionarioService.desvincularFuncionario |
| `GET /usuarios/:id` | [findOne](../../src/modules/usuario/controller/usuario.controller.ts#L92) | SupabaseAuthGuard, RolesGuard | PROPRIETARIO, GERENTE | usuarioService.findOne |
| `PATCH /usuarios/:id` | [update](../../src/modules/usuario/controller/usuario.controller.ts#L105) | SupabaseAuthGuard, RolesGuard | PROPRIETARIO, GERENTE | usuarioService.update |
| `PATCH /usuarios/:id/cargo` | [updateCargo](../../src/modules/usuario/controller/usuario.controller.ts#L118) | SupabaseAuthGuard, RolesGuard | PROPRIETARIO, GERENTE | usuarioService.updateCargo |
| `DELETE /usuarios/:id` | [remove](../../src/modules/usuario/controller/usuario.controller.ts#L137) | SupabaseAuthGuard, RolesGuard | PROPRIETARIO | usuarioService.remove |
