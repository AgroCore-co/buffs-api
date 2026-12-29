BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION public.buffs_usuario_atual() RETURNS uuid
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT nullif(current_setting('buffs.usuario_id', true), '')::uuid
$$;

CREATE FUNCTION public.buffs_organizacao_atual() RETURNS uuid
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT nullif(current_setting('buffs.organizacao_id', true), '')::uuid
$$;

-- As consultas internas a vínculos evitam a recursão das políticas.
CREATE FUNCTION public.buffs_cargo_organizacao(organizacao_id uuid) RETURNS varchar
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT v.cargo FROM public.usuarioorganizacao v
  WHERE v.id_organizacao = organizacao_id AND v.id_usuario = public.buffs_usuario_atual()
$$;

CREATE FUNCTION public.buffs_gere_membros(organizacao_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT public.buffs_organizacao_atual() = organizacao_id
    AND (public.buffs_cargo_organizacao(organizacao_id) = 'ADMIN'
      OR EXISTS (
        SELECT 1 FROM public.usuariopropriedade v
        JOIN public.propriedade p USING (id_propriedade, id_organizacao)
        WHERE v.id_organizacao = organizacao_id AND v.id_usuario = public.buffs_usuario_atual()
          AND v.cargo = 'GERENTE' AND p.deleted_at IS NULL
      ))
$$;

CREATE FUNCTION public.buffs_gere_vinculo_propriedade(propriedade_id uuid, organizacao_id uuid, cargo_alvo varchar) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT FROM public.propriedade p
    WHERE p.id_propriedade = propriedade_id AND p.id_organizacao = organizacao_id
      AND p.id_organizacao = public.buffs_organizacao_atual() AND p.deleted_at IS NULL
      AND (p.id_dono = public.buffs_usuario_atual()
        OR ((cargo_alvo IS NULL OR cargo_alvo <> 'GERENTE') AND EXISTS (
          SELECT FROM public.usuariopropriedade v
          WHERE v.id_propriedade = propriedade_id AND v.id_organizacao = organizacao_id
            AND v.id_usuario = public.buffs_usuario_atual() AND v.cargo = 'GERENTE'
        )))
  )
$$;

CREATE FUNCTION public.buffs_criar_organizacao(nome_organizacao varchar) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  ator uuid := public.buffs_usuario_atual();
  nova uuid;
BEGIN
  IF public.buffs_organizacao_atual() IS NOT NULL OR NOT EXISTS (
    SELECT FROM public.usuario u WHERE u.id_usuario = ator AND u.cargo = 'PROPRIETARIO'
  ) THEN
    RAISE EXCEPTION 'Conta sem permissão para criar uma organização' USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('onboarding:' || ator::text, 0));
  INSERT INTO public.organizacao (nome) VALUES (nome_organizacao) RETURNING id_organizacao INTO nova;
  INSERT INTO public.usuarioorganizacao (id_organizacao, id_usuario, cargo) VALUES (nova, ator, 'ADMIN');
  RETURN nova;
END
$$;

-- O endereço é bloqueado antes de consultar usos, inclusive os ocultos pelo RLS.
CREATE FUNCTION public.buffs_endereco_para_propriedade(endereco_id uuid, organizacao_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  criador uuid;
BEGIN
  IF public.buffs_organizacao_atual() IS DISTINCT FROM organizacao_id
      OR public.buffs_cargo_organizacao(organizacao_id) IS DISTINCT FROM 'ADMIN' THEN
    RETURN false;
  END IF;

  SELECT e.id_criador INTO criador FROM public.endereco e
  WHERE e.id_endereco = endereco_id AND e.deleted_at IS NULL FOR UPDATE;

  RETURN FOUND AND NOT EXISTS (
    SELECT FROM public.propriedade p WHERE p.id_endereco = endereco_id AND p.id_organizacao <> organizacao_id
  ) AND (
    criador = public.buffs_usuario_atual() OR EXISTS (
      SELECT FROM public.propriedade p WHERE p.id_endereco = endereco_id AND p.id_organizacao = organizacao_id
    )
  );
END
$$;

CREATE FUNCTION public.buffs_edita_endereco(endereco_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT (
    EXISTS (SELECT FROM public.propriedade p WHERE p.id_endereco = endereco_id AND p.deleted_at IS NULL)
    AND NOT EXISTS (
      SELECT FROM public.propriedade p WHERE p.id_endereco = endereco_id
      AND (
        p.id_organizacao IS DISTINCT FROM public.buffs_organizacao_atual()
        OR (p.deleted_at IS NULL AND p.id_dono IS DISTINCT FROM public.buffs_usuario_atual()
          AND NOT EXISTS (
            SELECT FROM public.usuariopropriedade v
            WHERE v.id_propriedade = p.id_propriedade AND v.id_organizacao = p.id_organizacao
              AND v.id_usuario = public.buffs_usuario_atual() AND v.cargo = 'GERENTE'
          ))
      )
    )
  )
$$;

CREATE FUNCTION public.buffs_le_endereco(endereco_id uuid, criador uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH perfil_proprio AS (
    SELECT EXISTS (
      SELECT FROM public.usuario u
      WHERE u.id_usuario = public.buffs_usuario_atual() AND u.id_endereco = endereco_id
    ) AS vinculado
  )
  SELECT EXISTS (
    SELECT FROM public.propriedade p
    WHERE p.id_endereco = endereco_id AND p.deleted_at IS NULL
      AND (public.buffs_acesso_propriedade(p.id_propriedade)
        OR (public.buffs_organizacao_atual() IS NULL AND (SELECT vinculado FROM perfil_proprio)
          AND public.buffs_cargo_organizacao(p.id_organizacao) IS NOT NULL
          AND (p.id_dono = public.buffs_usuario_atual() OR EXISTS (
            SELECT FROM public.usuariopropriedade v
            WHERE v.id_propriedade = p.id_propriedade AND v.id_organizacao = p.id_organizacao
              AND v.id_usuario = public.buffs_usuario_atual()
          ))))
  ) OR (
    (criador = public.buffs_usuario_atual()
      OR (public.buffs_organizacao_atual() IS NULL AND (SELECT vinculado FROM perfil_proprio)))
    AND NOT EXISTS (SELECT FROM public.propriedade p WHERE p.id_endereco = endereco_id)
  )
$$;

-- A descoberta usada pelos jobs retorna apenas a chave e o nome de propriedades ativas.
CREATE FUNCTION public.buffs_propriedades_para_jobs() RETURNS TABLE (id uuid, nome varchar)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT p.id_propriedade, p.nome FROM public.propriedade p
  WHERE p.deleted_at IS NULL AND public.buffs_usuario_atual() IS NULL
    AND public.buffs_organizacao_atual() IS NULL
    AND nullif(current_setting('buffs.job_propriedade_id', true), '') IS NULL
  ORDER BY p.id_propriedade
$$;

REVOKE ALL ON FUNCTION public.buffs_usuario_atual(), public.buffs_organizacao_atual(),
  public.buffs_cargo_organizacao(uuid), public.buffs_gere_membros(uuid),
  public.buffs_gere_vinculo_propriedade(uuid, uuid, varchar),
  public.buffs_criar_organizacao(varchar), public.buffs_endereco_para_propriedade(uuid, uuid),
  public.buffs_edita_endereco(uuid), public.buffs_le_endereco(uuid, uuid),
  public.buffs_propriedades_para_jobs() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buffs_usuario_atual(), public.buffs_organizacao_atual(),
  public.buffs_cargo_organizacao(uuid), public.buffs_gere_membros(uuid),
  public.buffs_gere_vinculo_propriedade(uuid, uuid, varchar),
  public.buffs_criar_organizacao(varchar), public.buffs_endereco_para_propriedade(uuid, uuid),
  public.buffs_edita_endereco(uuid), public.buffs_le_endereco(uuid, uuid),
  public.buffs_propriedades_para_jobs() TO buffs_api;

-- O Supabase pode conceder EXECUTE por padrão ao criar funções em public.
DO $$
DECLARE
  papel text;
  assinatura regprocedure;
BEGIN
  FOREACH assinatura IN ARRAY ARRAY[
    'public.buffs_usuario_atual()'::regprocedure, 'public.buffs_organizacao_atual()'::regprocedure,
    'public.buffs_cargo_organizacao(uuid)'::regprocedure, 'public.buffs_gere_membros(uuid)'::regprocedure,
    'public.buffs_gere_vinculo_propriedade(uuid, uuid, varchar)'::regprocedure,
    'public.buffs_criar_organizacao(varchar)'::regprocedure, 'public.buffs_endereco_para_propriedade(uuid, uuid)'::regprocedure,
    'public.buffs_edita_endereco(uuid)'::regprocedure, 'public.buffs_le_endereco(uuid, uuid)'::regprocedure,
    'public.buffs_propriedades_para_jobs()'::regprocedure
  ] LOOP
    FOR papel IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'authenticator', 'service_role') LOOP
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM %I', assinatura, papel);
      IF has_function_privilege(papel, assinatura, 'EXECUTE') THEN
        RAISE EXCEPTION 'Privilégio herdado de execução em % para %', assinatura, papel;
      END IF;
    END LOOP;
  END LOOP;
END
$$;

ALTER TABLE public.propriedade ENABLE ROW LEVEL SECURITY;
CREATE POLICY buffs_api_le_propriedade ON public.propriedade AS RESTRICTIVE FOR SELECT TO buffs_api
USING (
  id_propriedade = nullif(current_setting('buffs.job_propriedade_id', true), '')::uuid
  OR ((public.buffs_organizacao_atual() IS NULL OR id_organizacao = public.buffs_organizacao_atual())
    AND public.buffs_cargo_organizacao(id_organizacao) IS NOT NULL
    AND (id_dono = public.buffs_usuario_atual() OR EXISTS (
      SELECT FROM public.usuariopropriedade v WHERE v.id_propriedade = propriedade.id_propriedade
        AND v.id_organizacao = propriedade.id_organizacao AND v.id_usuario = public.buffs_usuario_atual()
    )))
);
CREATE POLICY buffs_api_cria_propriedade ON public.propriedade AS RESTRICTIVE FOR INSERT TO buffs_api
WITH CHECK (
  id_dono = public.buffs_usuario_atual() AND id_organizacao = public.buffs_organizacao_atual()
  AND public.buffs_cargo_organizacao(id_organizacao) = 'ADMIN'
  AND public.buffs_endereco_para_propriedade(id_endereco, id_organizacao)
);
-- SELECT FOR UPDATE/SHARE também exige política UPDATE. SELECT limita as linhas do lock.
CREATE POLICY buffs_api_edita_propriedade ON public.propriedade AS RESTRICTIVE FOR UPDATE TO buffs_api
USING (true)
WITH CHECK (id_dono = public.buffs_usuario_atual() AND id_organizacao = public.buffs_organizacao_atual()
  AND public.buffs_cargo_organizacao(id_organizacao) IS NOT NULL);
REVOKE UPDATE ON public.propriedade FROM buffs_api;
GRANT UPDATE (nome, p_abcb, tipo_manejo, deleted_at, updated_at) ON public.propriedade TO buffs_api;

ALTER TABLE public.endereco ENABLE ROW LEVEL SECURITY;
CREATE POLICY buffs_api_le_endereco ON public.endereco AS RESTRICTIVE FOR SELECT TO buffs_api
USING (public.buffs_le_endereco(id_endereco, id_criador));
CREATE POLICY buffs_api_cria_endereco ON public.endereco AS RESTRICTIVE FOR INSERT TO buffs_api
WITH CHECK (id_criador = public.buffs_usuario_atual()
  AND (public.buffs_organizacao_atual() IS NULL OR public.buffs_cargo_organizacao(public.buffs_organizacao_atual()) = 'ADMIN'));
CREATE POLICY buffs_api_edita_endereco ON public.endereco AS RESTRICTIVE FOR UPDATE TO buffs_api
USING (public.buffs_edita_endereco(id_endereco))
WITH CHECK (public.buffs_edita_endereco(id_endereco));
REVOKE UPDATE ON public.endereco FROM buffs_api;
GRANT UPDATE (pais, estado, cidade, bairro, rua, cep, numero, ponto_referencia, deleted_at) ON public.endereco TO buffs_api;

ALTER TABLE public.usuarioorganizacao ENABLE ROW LEVEL SECURITY;
CREATE POLICY buffs_api_le_vinculo_org ON public.usuarioorganizacao AS RESTRICTIVE FOR SELECT TO buffs_api
USING (
  (id_usuario = public.buffs_usuario_atual()
    AND (public.buffs_organizacao_atual() IS NULL OR id_organizacao = public.buffs_organizacao_atual()))
  OR public.buffs_gere_membros(id_organizacao)
);
CREATE POLICY buffs_api_cria_vinculo_org ON public.usuarioorganizacao AS RESTRICTIVE FOR INSERT TO buffs_api
WITH CHECK (cargo = 'MEMBRO' AND public.buffs_gere_membros(id_organizacao));
CREATE POLICY buffs_api_trava_vinculo_org ON public.usuarioorganizacao AS RESTRICTIVE FOR UPDATE TO buffs_api
USING (true) WITH CHECK (false);
CREATE POLICY buffs_api_revoga_vinculo_org ON public.usuarioorganizacao AS RESTRICTIVE FOR DELETE TO buffs_api
USING (
  id_organizacao = public.buffs_organizacao_atual() AND public.buffs_cargo_organizacao(id_organizacao) = 'ADMIN'
  AND cargo = 'MEMBRO' AND id_usuario <> public.buffs_usuario_atual()
);

ALTER TABLE public.usuariopropriedade ENABLE ROW LEVEL SECURITY;
CREATE POLICY buffs_api_le_vinculo_propriedade ON public.usuariopropriedade AS RESTRICTIVE FOR SELECT TO buffs_api
USING (
  (id_usuario = public.buffs_usuario_atual()
    AND (public.buffs_organizacao_atual() IS NULL OR id_organizacao = public.buffs_organizacao_atual()))
  OR public.buffs_gere_vinculo_propriedade(id_propriedade, id_organizacao, NULL)
);
CREATE POLICY buffs_api_cria_vinculo_propriedade ON public.usuariopropriedade AS RESTRICTIVE FOR INSERT TO buffs_api
WITH CHECK (
  id_usuario <> public.buffs_usuario_atual()
  AND public.buffs_gere_vinculo_propriedade(id_propriedade, id_organizacao, cargo)
);
CREATE POLICY buffs_api_edita_vinculo_propriedade ON public.usuariopropriedade AS RESTRICTIVE FOR UPDATE TO buffs_api
USING (
  id_usuario <> public.buffs_usuario_atual()
  AND public.buffs_gere_vinculo_propriedade(id_propriedade, id_organizacao, cargo)
)
WITH CHECK (
  id_usuario <> public.buffs_usuario_atual()
  AND public.buffs_gere_vinculo_propriedade(id_propriedade, id_organizacao, cargo)
);
CREATE POLICY buffs_api_revoga_vinculo_propriedade ON public.usuariopropriedade AS RESTRICTIVE FOR DELETE TO buffs_api
USING (
  id_usuario <> public.buffs_usuario_atual()
  AND public.buffs_gere_vinculo_propriedade(id_propriedade, id_organizacao, cargo)
);
REVOKE UPDATE ON public.usuariopropriedade FROM buffs_api;
GRANT UPDATE (cargo) ON public.usuariopropriedade TO buffs_api;

REVOKE INSERT ON public.organizacao FROM buffs_api;
CREATE POLICY buffs_api_le_organizacao ON public.organizacao AS RESTRICTIVE FOR SELECT TO buffs_api
USING (public.buffs_cargo_organizacao(id_organizacao) IS NOT NULL
  AND (public.buffs_organizacao_atual() IS NULL OR id_organizacao = public.buffs_organizacao_atual()));

CREATE INDEX idx_propriedade_endereco ON public.propriedade (id_endereco);

COMMIT;
