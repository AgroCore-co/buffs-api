BEGIN;
SET LOCAL lock_timeout = '5s';

-- O Passport chama esta função com o sub do token já verificado.
CREATE FUNCTION public.buffs_resolver_identidade(identidade varchar)
RETURNS TABLE (id_usuario uuid, cargo varchar, nome varchar)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT u.id_usuario, u.cargo, u.nome FROM public.usuario u WHERE u.auth_id = identidade
$$;

-- A verificação de duplicidade permanece global e retorna apenas existência.
CREATE FUNCTION public.buffs_existe_perfil(email_perfil varchar, identidade varchar) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT FROM public.usuario u WHERE u.email = email_perfil OR u.auth_id = identidade
  )
$$;

CREATE FUNCTION public.buffs_criar_perfil_proprietario(identidade varchar, nome_perfil varchar, email_perfil varchar, telefone_perfil varchar)
RETURNS public.usuario
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog AS $$
  INSERT INTO public.usuario (auth_id, nome, email, telefone, cargo)
  SELECT identidade, nome_perfil, email_perfil, telefone_perfil, 'PROPRIETARIO'
  WHERE public.buffs_usuario_atual() IS NULL AND public.buffs_organizacao_atual() IS NULL
    AND nullif(current_setting('buffs.job_propriedade_id', true), '') IS NULL
  RETURNING *
$$;

CREATE FUNCTION public.buffs_administra_perfil(alvo uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT FROM public.propriedade p
    WHERE p.id_organizacao = public.buffs_organizacao_atual() AND p.deleted_at IS NULL
      AND (p.id_dono = alvo OR EXISTS (
        SELECT FROM public.usuariopropriedade v
        WHERE v.id_propriedade = p.id_propriedade AND v.id_organizacao = p.id_organizacao
          AND v.id_usuario = alvo
      ))
      AND public.buffs_gere_vinculo_propriedade(p.id_propriedade, p.id_organizacao, NULL)
  )
$$;

CREATE FUNCTION public.buffs_endereco_atual_do_perfil() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT u.id_endereco FROM public.usuario u WHERE u.id_usuario = public.buffs_usuario_atual()
$$;

-- As consultas operacionais conservam a autoria sem liberar o perfil completo.
CREATE FUNCTION public.buffs_autoria_operacao(origem text, registro uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT CASE origem WHEN 'ordenha' THEN jsonb_build_object('idUsuario', u.id_usuario, 'nome', u.nome)
                                 ELSE jsonb_build_object('nome', u.nome) END
  FROM (
    SELECT d.id_usuario, d.id_propriedade FROM public.dadoslactacao d
    WHERE origem = 'ordenha' AND d.id_lact = registro AND d.deleted_at IS NULL
    UNION ALL
    SELECT a.id_usuario, a.id_propriedade FROM public.alimregistro a
    WHERE origem = 'alimentacao' AND a.id_registro = registro AND a.deleted_at IS NULL
  ) operacao
  JOIN public.usuario u USING (id_usuario)
  WHERE public.buffs_acesso_propriedade(operacao.id_propriedade)
$$;

DO $$
DECLARE
  assinatura regprocedure;
  papel text;
BEGIN
  FOREACH assinatura IN ARRAY ARRAY[
    'public.buffs_resolver_identidade(varchar)'::regprocedure,
    'public.buffs_existe_perfil(varchar,varchar)'::regprocedure,
    'public.buffs_criar_perfil_proprietario(varchar,varchar,varchar,varchar)'::regprocedure,
    'public.buffs_administra_perfil(uuid)'::regprocedure,
    'public.buffs_endereco_atual_do_perfil()'::regprocedure,
    'public.buffs_autoria_operacao(text,uuid)'::regprocedure
  ] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', assinatura);
    FOR papel IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'authenticator', 'service_role') LOOP
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %I', assinatura, papel);
      IF has_function_privilege(papel, assinatura, 'EXECUTE') THEN
        RAISE EXCEPTION 'Privilégio herdado de execução em % para %', assinatura, papel;
      END IF;
    END LOOP;
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO buffs_api', assinatura);
  END LOOP;
END
$$;

ALTER TABLE public.usuario ENABLE ROW LEVEL SECURITY;
CREATE POLICY buffs_api_le_perfil ON public.usuario AS RESTRICTIVE FOR SELECT TO buffs_api
USING (id_usuario = public.buffs_usuario_atual() OR public.buffs_administra_perfil(id_usuario));
CREATE POLICY buffs_api_cria_perfil_funcionario ON public.usuario AS RESTRICTIVE FOR INSERT TO buffs_api
WITH CHECK (
  cargo IN ('GERENTE', 'FUNCIONARIO', 'VETERINARIO')
  AND EXISTS (
    SELECT FROM public.propriedade p
    WHERE p.id_propriedade = nullif(current_setting('buffs.cadastro_propriedade_id', true), '')::uuid
      AND public.buffs_gere_vinculo_propriedade(p.id_propriedade, p.id_organizacao, usuario.cargo)
      AND (usuario.id_endereco IS NULL OR (usuario.id_endereco = p.id_endereco AND EXISTS (
        SELECT FROM public.endereco e WHERE e.id_endereco = usuario.id_endereco AND e.deleted_at IS NULL
      )))
  )
);
CREATE POLICY buffs_api_edita_perfil ON public.usuario AS RESTRICTIVE FOR UPDATE TO buffs_api
USING (id_usuario = public.buffs_usuario_atual())
WITH CHECK (
  id_usuario = public.buffs_usuario_atual()
  AND (id_endereco IS NULL OR id_endereco = public.buffs_endereco_atual_do_perfil())
);
REVOKE UPDATE ON public.usuario FROM buffs_api;
GRANT UPDATE (nome, telefone, id_endereco, updated_at) ON public.usuario TO buffs_api;

-- Raças conservam a política global da API da migração 0006.
-- O ETL legado pode estar ausente em bancos que já removeram o worker.
DO $$
DECLARE
  papel text;
  colunas text;
  privilegio text;
BEGIN
  IF to_regclass('public.etl_jobs') IS NOT NULL THEN
    ALTER TABLE public.etl_jobs ENABLE ROW LEVEL SECURITY;
    CREATE POLICY buffs_api_bloqueia_etl ON public.etl_jobs AS RESTRICTIVE TO buffs_api
      USING (false) WITH CHECK (false);

    SELECT string_agg(quote_ident(attname), ', ') INTO colunas FROM pg_attribute
    WHERE attrelid = 'public.etl_jobs'::regclass AND attnum > 0 AND NOT attisdropped;
    REVOKE ALL ON TABLE public.etl_jobs FROM PUBLIC;
    IF colunas IS NOT NULL THEN
      EXECUTE format('REVOKE ALL (%s) ON TABLE public.etl_jobs FROM PUBLIC', colunas);
    END IF;

    FOR papel IN SELECT rolname FROM pg_roles WHERE rolname IN ('buffs_api', 'anon', 'authenticated', 'authenticator') LOOP
      EXECUTE format('REVOKE ALL ON TABLE public.etl_jobs FROM %I', papel);
      IF colunas IS NOT NULL THEN
        EXECUTE format('REVOKE ALL (%s) ON TABLE public.etl_jobs FROM %I', colunas, papel);
      END IF;
      FOREACH privilegio IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN'] LOOP
        IF has_table_privilege(papel, 'public.etl_jobs', privilegio)
          OR (CASE WHEN privilegio IN ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES') THEN
                has_any_column_privilege(papel, 'public.etl_jobs', privilegio) ELSE false END) THEN
          RAISE EXCEPTION 'Privilégio herdado indevido no ETL legado para % (%)', papel, privilegio;
        END IF;
      END LOOP;
    END LOOP;
  END IF;
END
$$;

COMMIT;
