# Diagnóstico e plano de resolução de RLS no Supabase

## Escopo e evidências

Inspeção de metadados em transação somente de leitura no projeto configurado para BUFFS (`snvnrhebdsrgoknsmrnp`), em 22/12/2026. O plugin conectado não listava esse projeto; o diagnóstico foi obtido pela conexão PostgreSQL configurada na API. Não foram lidos registros de negócio nem alteradas políticas, permissões ou dados.

- As 23 tabelas `public` estão com RLS desativado e nenhuma política cadastrada. Em todas, o papel `authenticated` tem permissões efetivas de SELECT, INSERT, UPDATE e DELETE e tem USAGE no esquema.
- Tabelas: `alertas`, `alimentacaodef`, `alimregistro`, `bufalo`, `ciclolactacao`, `coleta`, `dadoslactacao`, `dadosreproducao`, `dadossanitarios`, `dadoszootecnicos`, `endereco`, `estoqueleite`, `etl_jobs`, `grupo`, `industria`, `lote`, `materialgenetico`, `medicacoes`, `movlote`, `propriedade`, `raca`, `usuario`, `usuariopropriedade`.
- O papel `anon` não tinha USAGE no esquema `public` nem privilégios de SELECT/INSERT/UPDATE/DELETE nas tabelas inspecionadas. Isso não demonstra a ausência de outros caminhos de acesso.
- A conexão PostgreSQL configurada na API autentica como `postgres`, papel com `BYPASSRLS`. Logo, ativar RLS não aplicará isolamento às consultas executadas atualmente por essa conexão. A API continua precisando de autorização própria até a arquitetura de acesso mudar.
- Não foram encontradas views nem funções `SECURITY DEFINER` no esquema `public`; não havia políticas no esquema `storage`. A ausência de políticas Storage, isoladamente, não comprova exposição ou defeito: dependem dos buckets e de seus modos de acesso, não avaliados.
- O Security Advisor do painel confirma que as 23 tabelas estão em esquema exposto ao PostgREST. Com as permissões concedidas a `authenticated` e RLS desligado, acessos autenticados pela Data API podem contornar a autorização da API. O comportamento dos clientes mobile e ETL não foi verificado.
- O código da API usa Drizzle via `DATABASE_URL` e Supabase Auth; não foi encontrado uso direto da Data API no frontend pesquisado. O cliente mobile e o ETL não estão neste workspace, portanto seus acessos não podem ser descartados.

## Resultado do Security Advisor

Consultado pelo painel do projeto em 22/12/2026: **23 erros**, todos `RLS Disabled in Public`, e **9 avisos**:

- Cinco funções com `search_path` mutável: `generate_possible_discard_milk`, `generate_optimal_milk`, `generate_discard_milk`, `generate_medium_milk` e `generate_good_milk`.
- Extensão `pg_trgm` instalada em `public`.
- Prazo de expiração de OTP acima do recomendado.
- Proteção contra senhas vazadas desativada.
- Atualizações de segurança do PostgreSQL disponíveis.

Antes de alterar funções ou mover extensão, levantar suas definições e dependências e testar em ambiente isolado. Avaliar prazo de OTP, disponibilidade da proteção de senhas e janela de atualização com os responsáveis. O plugin Supabase ainda não tinha acesso ao projeto; o Advisor foi consultado diretamente na interface do painel.

## Plano de resolução

1. **Conter a exposição.** Confirmar o ambiente, configurações de Data API, consumidores e necessidade de acesso direto. Se o acesso direto não for necessário, preparar a remoção do esquema da Data API ou revogação seletiva de privilégios para `anon`/`authenticated`, com teste de compatibilidade e rollback antes da aplicação. Se existir dependência legítima, definir políticas apropriadas antes de restringir o acesso. Não usar políticas `USING (true)` como solução.
2. **Mapear autorização e dados.** Inventariar tabelas por propriedade, relações indiretas, catálogos compartilhados, perfis, usuários, Storage, operações privilegiadas e processos externos. Definir a conta/tenant acima das propriedades, vínculos, papéis e regras para usuário em múltiplas contas. Verificar o mapeamento `auth.uid()` → `usuario.auth_id` → propriedade/vínculo, sem confiar em metadados editáveis pelo usuário.
3. **Preparar em ambiente isolado.** Criar migrações versionadas para RLS e concessões mínimas por tabela e operação; distinguir tabelas internas, catálogos compartilhados e dados por tenant. Aplicar `USING` e `WITH CHECK` conforme leitura, criação, alteração e exclusão. Revisar funções, views, permissões de execução e Storage quando existirem, evitando caminhos privilegiados expostos ou recursão de políticas.
4. **Decidir o papel da API.** Inventariar queries, jobs e integrações que usam `postgres`/service role. Planejar migração para privilégios mínimos e propagação segura de identidade por requisição, ou documentar explicitamente a API como fronteira privilegiada com testes completos de autorização. RLS na Data API não protege por si só consultas da conexão que possui `BYPASSRLS`.
5. **Testar antes de publicar.** Em banco isolado com cópia de esquema, testar anon, usuários de dois tenants, proprietário, gerente e funcionário; SELECT/INSERT/UPDATE/DELETE, alteração de vínculo/propriedade, identidade sem vínculo, sync offline, cargas legítimas e jobs. Verificar permissões de catálogo e garantir que um usuário não acesse nem altere linhas de outra conta. Testar API, frontend, mobile e ETL conforme inventário.
6. **Implantar de forma controlada.** Revisar migrations e comandos de rollback, aplicar primeiro em homologação, medir desempenho/índices, executar advisors de segurança e testes com papéis reais. Publicar em produção com monitoramento de erros e rollback disponível; não alterar políticas no banco ativo até validar o plano e as dependências.

Referência: [Documentação oficial de RLS do Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security).
