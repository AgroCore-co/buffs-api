-- A política é exclusiva do backend confiável. O NestJS ainda autoriza cada propriedade.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
  tabela text;
  destino text;
  privilegio text;
  tabelas_api CONSTANT text[] := ARRAY[
    'alertas', 'alimentacaodef', 'alimregistro', 'bufalo', 'ciclolactacao', 'coleta',
    'dadoslactacao', 'dadosreproducao', 'dadossanitarios', 'dadoszootecnicos', 'endereco',
    'estoqueleite', 'grupo', 'industria', 'lote', 'materialgenetico', 'medicacoes', 'movlote',
    'propriedade', 'raca', 'usuario', 'usuariopropriedade'
  ];
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'buffs_api') THEN
    CREATE ROLE buffs_api NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  END IF;
  IF EXISTS (
    SELECT FROM pg_roles
    WHERE rolname = 'buffs_api'
      AND (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
  ) OR EXISTS (
    SELECT FROM pg_auth_members WHERE member = 'buffs_api'::regrole
  ) OR EXISTS (
    SELECT FROM pg_class WHERE relowner = 'buffs_api'::regrole
  ) OR EXISTS (
    SELECT FROM pg_namespace WHERE nspowner = 'buffs_api'::regrole
  ) OR EXISTS (
    SELECT FROM pg_database WHERE datdba = 'buffs_api'::regrole
  ) THEN
    RAISE EXCEPTION 'buffs_api precisa ser um papel de permissões sem login, herança privilegiada ou propriedade de objetos';
  END IF;

  FOR destino IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'authenticator', 'service_role')
  LOOP
    IF pg_has_role(destino, 'buffs_api', 'MEMBER') THEN
      RAISE EXCEPTION 'O papel % não pode assumir buffs_api', destino;
    END IF;
  END LOOP;

  REVOKE CREATE ON SCHEMA public FROM PUBLIC, buffs_api;
  GRANT USAGE ON SCHEMA public TO buffs_api;
  IF EXISTS (SELECT FROM pg_namespace WHERE nspname = 'extensions') THEN
    GRANT USAGE ON SCHEMA extensions TO buffs_api;
  END IF;

  FOREACH tabela IN ARRAY tabelas_api || ARRAY['etl_jobs']
  LOOP
    IF tabela = 'etl_jobs' AND to_regclass('public.etl_jobs') IS NULL THEN
      CONTINUE;
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tabela);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, buffs_api', tabela);
    FOR destino IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
    LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', tabela, destino);
      -- Detecta ACL de coluna ou acesso que continua disponível por herança.
      FOREACH privilegio IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']
      LOOP
        IF has_table_privilege(destino, format('public.%I', tabela), privilegio)
          OR (CASE WHEN privilegio IN ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES')
                 THEN has_any_column_privilege(destino, format('public.%I', tabela), privilegio)
                 ELSE false END)
        THEN
          RAISE EXCEPTION 'Privilégio efetivo inesperado em public.% para % (%)', tabela, destino, privilegio;
        END IF;
      END LOOP;
    END LOOP;

    IF tabela <> 'etl_jobs' THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE ON TABLE public.%I TO buffs_api', tabela);
      EXECUTE format('DROP POLICY IF EXISTS buffs_api_operacao ON public.%I', tabela);
      EXECUTE format('CREATE POLICY buffs_api_operacao ON public.%I TO buffs_api USING (true) WITH CHECK (true)', tabela);
    END IF;
  END LOOP;

  -- Desligamento remove o vínculo. As entidades de negócio usam exclusão lógica.
  GRANT DELETE ON TABLE public.usuariopropriedade TO buffs_api;

  -- Afeta objetos futuros criados pelo papel que executa as migrações.
  ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM PUBLIC;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM PUBLIC;
  FOR destino IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')
  LOOP
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I', destino);
    EXECUTE format('ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I', destino);
  END LOOP;
END
$$;

COMMIT;
