BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE INDEX idx_dadossanitarios_retorno_propriedade
  ON public.dadossanitarios (id_propriedade, dt_retorno, id_sanit)
  WHERE necessita_retorno AND deleted_at IS NULL;

CREATE INDEX idx_alertas_pendentes_origem
  ON public.alertas (id_propriedade, tipo_evento_origem, nicho, id_evento_origem, animal_id)
  WHERE visto IS NOT TRUE AND deleted_at IS NULL;

-- Usa a mesma autorização por propriedade nas escritas em lote, sem repeti-la por animal.
ALTER POLICY buffs_api_escopo_rebanho ON public.bufalo
WITH CHECK (id_propriedade = ANY (ARRAY(
  SELECT p.id_propriedade FROM public.propriedade p
  WHERE public.buffs_acesso_propriedade(p.id_propriedade)
)));

COMMIT;
