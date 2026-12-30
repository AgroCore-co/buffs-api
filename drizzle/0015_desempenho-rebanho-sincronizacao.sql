BEGIN;
SET LOCAL lock_timeout = '5s';

-- A sincronização incremental também entrega os registros removidos.
CREATE INDEX idx_bufalo_sync_propriedade
  ON public.bufalo (id_propriedade, updated_at DESC, created_at DESC);
CREATE INDEX idx_alertas_sync_propriedade
  ON public.alertas (id_propriedade, updated_at DESC, data_alerta DESC);

CREATE INDEX idx_bufalo_listagem_propriedade
  ON public.bufalo (id_propriedade, status DESC, dt_nascimento)
  WHERE deleted_at IS NULL;

-- Resolve o conjunto de propriedades uma vez por consulta, usando a mesma autorização.
-- ALTER POLICY preserva o WITH CHECK aplicado às gravações.
ALTER POLICY buffs_api_escopo_rebanho ON public.bufalo
USING (id_propriedade = ANY (ARRAY(
  SELECT p.id_propriedade FROM public.propriedade p
  WHERE public.buffs_acesso_propriedade(p.id_propriedade)
)));

ALTER POLICY buffs_api_escopo_propriedade ON public.alertas
USING (id_propriedade = ANY (ARRAY(
  SELECT p.id_propriedade FROM public.propriedade p
  WHERE public.buffs_acesso_propriedade(p.id_propriedade)
)));

COMMIT;
