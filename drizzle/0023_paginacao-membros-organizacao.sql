BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE INDEX idx_usuarioorganizacao_cargo_membro
  ON public.usuarioorganizacao (id_organizacao, cargo, id_usuario);
CREATE INDEX idx_usuariopropriedade_fazenda_cargo_membro
  ON public.usuariopropriedade (id_organizacao, id_propriedade, cargo, id_usuario);
CREATE INDEX idx_propriedade_org_titular_ativa
  ON public.propriedade (id_organizacao, id_dono) WHERE deleted_at IS NULL AND id_dono IS NOT NULL;

-- A função SQL privada pode ser incorporada ao plano para empurrar os filtros
-- para cada fonte do vínculo. A função administrativa fixa o search_path.
CREATE FUNCTION public.buffs_vinculos_ativos_membros(org uuid, fazenda uuid, cargo_local varchar)
RETURNS TABLE (id_usuario uuid, id_propriedade uuid, nome varchar, cargo varchar)
LANGUAGE sql STABLE AS $$
  SELECT p.id_dono, p.id_propriedade, p.nome, 'PROPRIETARIO'::varchar
  FROM public.propriedade p
  WHERE p.id_organizacao = org AND p.deleted_at IS NULL AND p.id_dono IS NOT NULL
    AND (fazenda IS NULL OR p.id_propriedade = fazenda)
    AND (cargo_local IS NULL OR cargo_local = 'PROPRIETARIO')
  UNION ALL
  SELECT v.id_usuario, p.id_propriedade, p.nome, v.cargo
  FROM public.usuariopropriedade v
  JOIN public.propriedade p USING (id_propriedade, id_organizacao)
  WHERE v.id_organizacao = org AND p.deleted_at IS NULL AND v.id_usuario IS DISTINCT FROM p.id_dono
    AND (fazenda IS NULL OR v.id_propriedade = fazenda)
    AND cargo_local IS DISTINCT FROM 'PROPRIETARIO'
    AND (cargo_local IS NULL OR v.cargo = cargo_local)
$$;

CREATE FUNCTION public.buffs_paginar_membros_propriedades(
  fazenda uuid, cargo_org varchar, cargo_local varchar, cursor_id uuid, tamanho integer
)
RETURNS TABLE (id_usuario uuid, cargo varchar, propriedades jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog
SET plan_cache_mode = force_custom_plan AS $$
DECLARE
  org uuid := public.buffs_organizacao_atual();
BEGIN
  IF org IS NULL OR public.buffs_cargo_organizacao(org) IS DISTINCT FROM 'ADMIN' THEN
    RAISE EXCEPTION 'Apenas administradores podem listar membros da organização' USING ERRCODE = '42501';
  END IF;
  IF tamanho IS NULL OR tamanho NOT BETWEEN 1 AND 101 OR cargo_org NOT IN ('ADMIN', 'MEMBRO')
    OR cargo_local NOT IN ('PROPRIETARIO', 'GERENTE', 'FUNCIONARIO', 'VETERINARIO') THEN
    RAISE EXCEPTION 'Filtros ou limite inválidos' USING ERRCODE = '22023';
  END IF;

  IF cursor_id IS NOT NULL AND NOT EXISTS (
    SELECT FROM public.usuarioorganizacao m
    WHERE m.id_organizacao = org AND m.id_usuario = cursor_id
      AND (cargo_org IS NULL OR m.cargo = cargo_org)
      AND ((fazenda IS NULL AND cargo_local IS NULL) OR EXISTS (
        SELECT FROM public.buffs_vinculos_ativos_membros(org, fazenda, cargo_local) v
        WHERE v.id_usuario = m.id_usuario
      ))
  ) THEN
    RAISE EXCEPTION 'Cursor inválido para esta consulta' USING ERRCODE = 'P0400';
  END IF;

  RETURN QUERY
  WITH membros AS NOT MATERIALIZED (
    SELECT m.id_usuario, m.cargo
    FROM public.usuarioorganizacao m
    WHERE m.id_organizacao = org
      AND (cargo_org IS NULL OR m.cargo = cargo_org)
      AND (cursor_id IS NULL OR m.id_usuario > cursor_id)
  ), elegiveis AS (
    -- Fazenda e titularidade têm poucos candidatos. Para os demais cargos, percorre
    -- os membros na ordem do cursor e verifica o vínculo até completar a página.
    (SELECT m.id_usuario, m.cargo
      FROM membros m
      JOIN (
        SELECT DISTINCT v.id_usuario
        FROM public.buffs_vinculos_ativos_membros(org, fazenda, cargo_local) v
        WHERE fazenda IS NOT NULL OR cargo_local = 'PROPRIETARIO'
      ) vinculo USING (id_usuario)
      ORDER BY m.id_usuario
      LIMIT tamanho)
    UNION ALL
    (SELECT m.id_usuario, m.cargo
      FROM membros m
      WHERE fazenda IS NULL AND cargo_local IS DISTINCT FROM 'PROPRIETARIO'
        AND (cargo_local IS NULL OR EXISTS (
          SELECT FROM public.buffs_vinculos_ativos_membros(org, NULL, cargo_local) v
          WHERE v.id_usuario = m.id_usuario
        ))
      ORDER BY m.id_usuario
      LIMIT tamanho)
  ), pagina AS MATERIALIZED (
    SELECT e.id_usuario, e.cargo FROM elegiveis e
  )
  SELECT m.id_usuario, m.cargo, COALESCE(vinculos.propriedades, '[]'::jsonb)
  FROM pagina m
  CROSS JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('idPropriedade', v.id_propriedade, 'nome', v.nome, 'cargo', v.cargo)
      ORDER BY v.nome, v.id_propriedade) AS propriedades
    FROM public.buffs_vinculos_ativos_membros(org, NULL, NULL) v
    WHERE v.id_usuario = m.id_usuario
  ) vinculos
  ORDER BY m.id_usuario;
END
$$;

REVOKE ALL ON FUNCTION public.buffs_vinculos_ativos_membros(uuid, uuid, varchar),
  public.buffs_paginar_membros_propriedades(uuid, varchar, varchar, uuid, integer) FROM PUBLIC, buffs_api;
GRANT EXECUTE ON FUNCTION public.buffs_paginar_membros_propriedades(uuid, varchar, varchar, uuid, integer) TO buffs_api;
DO $$
DECLARE papel text;
BEGIN
  FOR papel IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','authenticator','service_role') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.buffs_vinculos_ativos_membros(uuid, uuid, varchar),
      public.buffs_paginar_membros_propriedades(uuid, varchar, varchar, uuid, integer) FROM %I', papel);
  END LOOP;
END
$$;

COMMIT;
