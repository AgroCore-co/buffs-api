# Uso do Supabase e oportunidades para o BUFFS

## O que o projeto utiliza

Levantamento do código da API e das configurações do projeto de teste. Não demonstra o uso por clientes ou serviços fora deste workspace.

- **PostgreSQL gerenciado:** a API usa `DATABASE_URL`, driver `postgres` e Drizzle para consultas e alterações. O projeto auditado executa PostgreSQL 17.12, com `pg_trgm` no esquema `extensions` e índice de busca no nome de búfalos. A conexão observada usa `postgres` com `BYPASSRLS`.
- **Autenticação:** `@supabase/supabase-js` executa `signUp`, `signInWithPassword` e `refreshSession`. O cliente administrativo executa `auth.admin.signOut`, `getUserById` e `deleteUser`, inclusive compensação quando a criação de perfil falha. A API valida o JWT via Passport com segredo configurado e consulta o perfil no banco. O painel mostrava provedores de e-mail e Google habilitados; a existência do provedor habilitado não comprova um fluxo Google implementado na API.
- **Data API e RLS:** o esquema `public` foi exposto ao PostgREST, mas não há uso direto de tabelas pela Data API identificado na API; as 23 tabelas têm RLS e acessos diretos a `anon`/`authenticated` revogados. As 23 sugestões informativas de ausência de políticas são intencionais. Isso não limita consultas feitas pelo papel privilegiado da API.
- **Operação:** são utilizados painel, Security Advisor e configuração de autenticação. O projeto de teste inspecionado não possui buckets; não foi encontrado uso de Storage, Realtime, Edge Functions, Vector, Cron ou Queues no código da API examinado. A ausência de uso no código não demonstra que esses serviços estejam desativados ou não sejam usados em outros clientes.

## Melhorias prioritárias

1. Continuar a revisão de todos os endpoints por ID, gravações, exclusões e listagens com testes de dois usuários e duas propriedades. Os domínios de dados sanitários e medicações receberam validações e testes, mas ainda precisam de garantias atômicas diante de alterações concorrentes. Não utilizar usuários nem dados reais enquanto houver caminhos sem autorização.
2. Planejar uma conta de banco de privilégios mínimos e uma estratégia de identidade e RLS por requisição. Não trocar a credencial antes de inventariar tabelas, sequências, migrações, jobs e operações administrativas e testá-los; RLS sem políticas adequadas bloqueia acesso.
3. Revisar cadastro e recuperação, confirmação de e-mail, validação de sessão/JWT, autenticação multifator e limites considerando a aplicação móvel. O painel de teste apresentou redirect local, confirmação de e-mail desativada, TOTP disponível e sessões de acesso de uma hora. TOTP disponível não significa MFA obrigatório.
4. Implantar backups com restauração testada, separar teste e produção, monitorar falhas e restringir credenciais e acesso da equipe. Usar migrações versionadas e conferir RLS e privilégios padrão em novas tabelas.

## Possibilidades com plano Pro

- Proteção nativa contra senhas vazadas; é necessário ativá-la após verificar o impacto no cadastro e na troca de senha. [Segurança de senhas](https://supabase.com/docs/guides/auth/password-security).
- Backups diários com retenção informada de sete dias para Pro e opção de recuperação pontual (PITR) como adicional; backups de banco não restauram objetos do Storage. Testar a restauração continua necessário. [Backups](https://supabase.com/docs/guides/platform/backups).
- Configuração de duração/inatividade e sessão única por usuário, conforme disponibilidade no painel e documentação. Avaliar o efeito no uso offline antes de habilitar. [Sessões](https://supabase.com/docs/guides/auth/sessions).
- Mais recursos e cotas, com custo base e eventuais custos adicionais por uso, computação e add-ons. A página consultada apresenta Pro a partir de US$ 25/mês; preços e limites devem ser confirmados antes de contratar. [Preços](https://supabase.com/pricing).

Storage pode ser considerado para documentos e imagens com buckets privados e políticas apropriadas; Realtime pode ser avaliado para atualizações online, sem substituir a fila offline; cron/filas podem apoiar tarefas assíncronas se seus requisitos operacionais forem adequados. A adoção desses recursos não é necessária para corrigir o isolamento existente.

## Relatórios no painel do projeto

A seção **Reports** do projeto BUFFS contém dois blocos baseados em consultas somente de leitura: **Saúde do banco — conexões e bloqueios**, com conexões atuais e contadores acumulados de deadlocks e arquivos temporários, e **Segurança — tabelas com RLS**, com total de tabelas públicas e quantas têm RLS habilitado. Os snippets foram compartilhados para leitura pelos membros do projeto. O bloco de RLS mede apenas a ativação, não verifica políticas, privilégios efetivos nem o isolamento da conexão privilegiada da API.
