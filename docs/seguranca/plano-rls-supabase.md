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

## Contenção preparada para acesso exclusivo pela API

O responsável confirmou que os consumidores acessam os dados somente pela API NestJS. O roteiro operacional [conter-data-api.sql](sql/conter-data-api.sql) ativa RLS nas 23 tabelas inventariadas, remove os privilégios de tabela de `anon` e `authenticated` e fixa o `search_path` das cinco funções que foram inspecionadas. A operação é transacional, rejeita políticas preexistentes e aborta se algum privilégio efetivo persistir por herança ou por concessão a `PUBLIC`. Não cria políticas permissivas.

**Situação anterior: preparado e testado em PostgreSQL isolado, com aplicação inicialmente bloqueada.** O painel apresentou o projeto como “Coming up” e uma mensagem de instabilidade do serviço, enquanto a conexão do pooler retornou `tenant/user not found`. Não é possível atribuir com certeza a falha à instabilidade, nem confirmar o estado atual de produção enquanto o projeto não estiver acessível.

Para executar o teste isolado, rode `test/seguranca/rls-postgres.sh` com Docker e a imagem `postgres:17-alpine` disponíveis. O teste cobre a continuidade de acesso do administrador, bloqueio de leitura e `TRUNCATE`, configuração das funções e reversão integral quando resta privilégio herdado. O teste usa tabelas e funções sintéticas; não substitui a validação da API e das funções reais.

Antes da aplicação em produção, conferir novamente a identidade do projeto, a lista de tabelas, políticas, concessões e definições das funções, e registrar as ACLs e configurações RLS e `search_path` originais para permitir restauração fiel. Validar o papel de conexão efetivamente usado pela API, existência de backup e plano de recuperação; após aplicar, verificar acesso legítimo pela API, bloqueio pela Data API e executar novamente o Security Advisor. A operação sobre as tabelas pode aguardar bloqueios, por isso o roteiro usa `lock_timeout` e reverte a transação em caso de erro. Não restaure permissões genéricas sem reproduzir o estado anterior.

A conexão atual da API usa `postgres` com `BYPASSRLS`: a contenção bloqueia o acesso direto das roles públicas, mas **não implementa isolamento entre tenants nas consultas da API**. A autorização da API continua essencial. Os avisos sobre `pg_trgm`, validade de OTP, proteção contra senhas vazadas e atualização do PostgreSQL permanecem pendentes; precisam de análise das dependências, disponibilidade no plano e condições de atualização antes de qualquer alteração.


## Aplicação e resultado posterior

Com o projeto novamente disponível, o roteiro de contenção foi aplicado em produção após verificar as 23 tabelas, a ausência de políticas e as definições das cinco funções. Foi feito registro temporário dos metadados de ACL, RLS e funções em `/tmp/buffs-security-before.json` no ambiente da operação; esse arquivo é temporário e não substitui um backup. Após a aplicação, confirmou-se RLS nas 23 tabelas, ausência de privilégios efetivos de SELECT e TRUNCATE para `anon` e `authenticated`, e execução das cinco funções com `search_path` fixado. O roteiro verifica os demais privilégios dentro da transação.

A extensão `pg_trgm` foi movida para `extensions` pelo roteiro [mover-pg-trgm.sql](sql/mover-pg-trgm.sql). O índice existente foi verificado como válido e a função de similaridade respondeu; o teste isolado `test/seguranca/pg-trgm-postgres.sh` também comprovou o uso do índice após a mudança. A validade de OTP por e-mail foi reduzida de 86400 para 3600 segundos, inclusive para links de e-mail.

O Security Advisor apresentou **zero erros, dois avisos e 23 sugestões informativas**: proteção contra senhas vazadas desativada e atualização de segurança do PostgreSQL pendente. A proteção é disponibilizada pelo Supabase no plano Pro ou superior; a organização está no plano Free. A atualização oferecida é de 17.4.1.069 para 17.12.0.012. A interface informa indisponibilidade de até uma hora, ausência de downgrade e alteração de collation com possível necessidade de reindexação. O painel exibia “No backups”; antes da atualização, confirmar uma cópia recuperável e combinar janela de manutenção.

A verificação executada usou conexão PostgreSQL privilegiada e testes isolados; **não houve teste ponta a ponta com credenciais reais da API nem do mobile**. A restrição direta não garante isolamento de tenants quando a API usa `postgres` com `BYPASSRLS`.

## Avaliação das sugestões e próximos passos

As 23 sugestões informativas do Security Advisor são `RLS Enabled No Policy`, uma por tabela. A ausência de políticas é intencional: as roles da Data API não precisam acessar essas tabelas e os privilégios de tabela foram revogados. Criar políticas apenas para remover o aviso não aumenta a segurança; políticas permissivas poderiam permitir acesso indevido se os privilégios fossem novamente concedidos. Caso seja autorizado acesso direto no futuro, será necessário desenhar e testar políticas de isolamento por tenant antes de conceder permissões.

A atualização de PostgreSQL para 17.12.0.012 foi iniciada pelo painel após o responsável confirmar a janela de indisponibilidade e que o projeto contém dados de teste descartáveis. O Supabase exibia a atualização em andamento no momento do registro; a conclusão, os índices, a conectividade e o Advisor precisam ser verificados depois que o serviço voltar.

Outras verificações recomendadas, ainda não concluídas:

1. Substituir o uso permanente de `postgres` por uma conta de aplicação com privilégios mínimos e definir como a identidade por requisição será aplicada. A contenção atual não impõe isolamento de tenant às consultas da API.
2. Auditar autorização por propriedade e tenant em endpoints e tarefas de segundo plano, com testes entre contas distintas. Revisar em particular a composição das informações do JWT e dos papéis obtidos do banco, bem como o ciclo de vida do cliente Supabase Auth compartilhado entre requisições.
3. Inventariar buckets e políticas Storage, funções expostas, papéis, permissões padrão para novas tabelas e acesso de integrações. A avaliação anterior de Storage não confirmou a configuração dos buckets.
4. Verificar configurações de autenticação, recuperação de conta, confirmação de e-mail, proteção de senhas e limites de requisições contra os fluxos reais. A proteção nativa contra senhas vazadas requer plano Pro ou superior.
5. Configurar backups recuperáveis e testar restauração antes de usar dados relevantes; revisar monitoramento, atualizações, segregação entre ambientes e rotação de segredos para produção.

## Validação após atualização e auditoria adicional

O projeto voltou a exibir estado saudável e a conexão confirmou PostgreSQL **17.12**. Não foram identificados índices marcados como inválidos ou não prontos no catálogo; o índice `public.idx_bufalo_nome_trgm` permanece válido e pronto. A versão de collation registrada para o banco coincide com a versão efetiva e não foram identificadas collations com versões divergentes. Essa inspeção de metadados não equivale a uma verificação física completa de todos os índices. A extensão `pg_trgm` permanece em `extensions`, sua função de similaridade respondeu e as cinco funções inspecionadas conservam `search_path=pg_catalog`.

O Security Advisor atualizado apresentou **zero erros, um aviso e 23 sugestões informativas**. O aviso restante é a proteção contra senhas vazadas desativada, recurso indicado como disponível no plano Pro ou superior. As sugestões são as 23 tabelas com RLS sem política, situação intencional para bloquear acesso direto. As 23 tabelas continuam com RLS; `anon` e `authenticated` não têm SELECT ou TRUNCATE efetivos nelas.

Foi identificado que novas tabelas e sequências criadas por `postgres` em `public` recebiam permissões padrão para `authenticated`. O roteiro [restringir-permissoes-padrao.sql](sql/restringir-permissoes-padrao.sql) foi testado em PostgreSQL isolado e aplicado ao projeto. Uma transação revertida no próprio banco confirmou que uma tabela e sequência novas não recebem acesso de `authenticated`, preservando o acesso padrão de `service_role`. A alteração se limita a objetos futuros criados por `postgres` em `public`; outros criadores e esquemas requerem revisão própria. Novas tabelas **ainda precisam ativar RLS explicitamente** e ser verificadas pelo Advisor.

Auditoria adicional de configuração: não havia buckets em Storage nem políticas no esquema Storage. Tokens de acesso têm validade de 3600 segundos; a detecção de reutilização de refresh tokens está ativada com intervalo de 10 segundos. TOTP está disponível, mas isso não demonstra que o MFA seja obrigatório ou que os usuários estejam cadastrados. O painel mostra Site URL `http://localhost:3000` e um redirect `http://127.0.0.1:8000/`, adequados apenas para fluxos locais; antes de produção, configurar destinos reais e testar login e recuperação. A confirmação de e-mail estava desativada na inspeção anterior e deve ser avaliada junto aos fluxos da aplicação. O painel continua exibindo ausência de backups; esta observação não comprova a inexistência de cópias externas.
