BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE INDEX idx_alertas_janela_queda_producao ON public.alertas
  (id_propriedade, animal_id, (coalesce(created_at, data_alerta)) DESC)
  WHERE tipo_evento_origem = 'QUEDA_PRODUCAO';

CREATE FUNCTION public.buffs_titular_para_job_queda(fazenda uuid) RETURNS varchar
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT u.auth_id
  FROM public.propriedade p
  JOIN public.usuario u ON u.id_usuario = p.id_dono
  JOIN public.usuarioorganizacao v ON v.id_usuario = u.id_usuario AND v.id_organizacao = p.id_organizacao
  WHERE p.id_propriedade = fazenda AND p.deleted_at IS NULL
    AND p.id_propriedade = nullif(current_setting('buffs.job_propriedade_id', true), '')::uuid
    AND public.buffs_usuario_atual() IS NULL AND public.buffs_organizacao_atual() IS NULL
$$;

REVOKE ALL ON FUNCTION public.buffs_titular_para_job_queda(uuid) FROM PUBLIC;
DO $$
DECLARE
  papel text;
BEGIN
  FOR papel IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','authenticator','service_role') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.buffs_titular_para_job_queda(uuid) FROM %I', papel);
  END LOOP;
END
$$;
GRANT EXECUTE ON FUNCTION public.buffs_titular_para_job_queda(uuid) TO buffs_api;

COMMIT;
