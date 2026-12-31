BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION public.buffs_listar_membros_propriedades()
RETURNS TABLE (id_usuario uuid, cargo varchar, propriedades jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  org uuid := public.buffs_organizacao_atual();
BEGIN
  IF org IS NULL OR public.buffs_cargo_organizacao(org) IS DISTINCT FROM 'ADMIN' THEN
    RAISE EXCEPTION 'Apenas administradores podem listar membros da organização' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH fazendas AS (
    SELECT p.id_propriedade, p.nome, p.id_dono
    FROM public.propriedade p WHERE p.id_organizacao = org AND p.deleted_at IS NULL
  ), vinculos AS (
    SELECT p.id_dono AS id_usuario, p.id_propriedade, p.nome, 'PROPRIETARIO'::varchar AS cargo
    FROM fazendas p WHERE p.id_dono IS NOT NULL
    UNION ALL
    SELECT v.id_usuario, p.id_propriedade, p.nome, v.cargo
    FROM public.usuariopropriedade v JOIN fazendas p USING (id_propriedade)
    WHERE v.id_organizacao = org AND v.id_usuario IS DISTINCT FROM p.id_dono
  )
  SELECT m.id_usuario, m.cargo,
    coalesce(jsonb_agg(jsonb_build_object('idPropriedade', v.id_propriedade, 'nome', v.nome, 'cargo', v.cargo)
      ORDER BY v.nome, v.id_propriedade) FILTER (WHERE v.id_propriedade IS NOT NULL), '[]'::jsonb)
  FROM public.usuarioorganizacao m
  LEFT JOIN vinculos v ON v.id_usuario = m.id_usuario
  WHERE m.id_organizacao = org
  GROUP BY m.id_usuario, m.cargo
  ORDER BY m.id_usuario;
END
$$;

REVOKE ALL ON FUNCTION public.buffs_listar_membros_propriedades() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buffs_listar_membros_propriedades() TO buffs_api;

DO $$
DECLARE
  papel text;
BEGIN
  FOR papel IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'authenticator', 'service_role') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.buffs_listar_membros_propriedades() FROM %I', papel);
  END LOOP;
END
$$;

COMMIT;
