BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION public.buffs_acesso_rebanho(id_fazenda uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.propriedade p
    WHERE p.id_propriedade = id_fazenda
      AND p.deleted_at IS NULL
      AND (
        p.id_propriedade = nullif(current_setting('buffs.job_propriedade_id', true), '')::uuid
        OR (
          p.id_organizacao = nullif(current_setting('buffs.organizacao_id', true), '')::uuid
          AND (
            p.id_dono = nullif(current_setting('buffs.usuario_id', true), '')::uuid
            OR EXISTS (
              SELECT 1 FROM public.usuariopropriedade v
              WHERE v.id_propriedade = p.id_propriedade
                AND v.id_organizacao = p.id_organizacao
                AND v.id_usuario = nullif(current_setting('buffs.usuario_id', true), '')::uuid
            )
          )
        )
      )
  );
$$;
REVOKE ALL ON FUNCTION public.buffs_acesso_rebanho(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buffs_acesso_rebanho(uuid) TO buffs_api;

-- A política restritiva também limita futuras políticas permissivas deste papel.
DO $$
DECLARE
  tabela text;
BEGIN
  FOREACH tabela IN ARRAY ARRAY['bufalo', 'grupo', 'lote'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tabela);
    EXECUTE format(
      'CREATE POLICY buffs_api_escopo_rebanho ON public.%I AS RESTRICTIVE TO buffs_api
       USING (public.buffs_acesso_rebanho(id_propriedade))
       WITH CHECK (public.buffs_acesso_rebanho(id_propriedade))',
      tabela
    );
  END LOOP;
END
$$;

COMMIT;
