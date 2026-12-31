BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE INDEX idx_convite_organizacao_conta_emissao
  ON public.conviteorganizacao (id_organizacao, id_usuario, criado_em DESC, id_convite);

-- Os filtros opcionais determinam o índice e a ordem que atendem à página.
CREATE FUNCTION public.buffs_paginar_convites_emitidos(
  filtro_estado text, destinatario uuid, inicio timestamptz, fim timestamptz, cursor_id uuid, tamanho integer
)
RETURNS TABLE (
  id_convite uuid, id_organizacao uuid, id_usuario uuid, criado_por uuid,
  criado_em timestamptz, expira_em timestamptz, aceito_em timestamptz,
  cancelado_em timestamptz, cancelado_por uuid, estado text, propriedades jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog
SET plan_cache_mode = force_custom_plan AS $$
DECLARE
  org uuid := public.buffs_organizacao_atual();
  agora timestamptz := statement_timestamp();
  cursor_data timestamptz;
BEGIN
  IF public.buffs_usuario_atual() IS NULL OR org IS NULL
    OR public.buffs_cargo_organizacao(org) IS DISTINCT FROM 'ADMIN' THEN
    RAISE EXCEPTION 'Administrador da organização exigido' USING ERRCODE = '42501';
  END IF;
  IF tamanho IS NULL OR tamanho NOT BETWEEN 1 AND 101 OR inicio > fim
    OR filtro_estado NOT IN ('ACEITO', 'CANCELADO', 'EXPIRADO', 'PENDENTE') THEN
    RAISE EXCEPTION 'Filtros ou limite inválidos' USING ERRCODE = '22023';
  END IF;

  IF cursor_id IS NOT NULL THEN
    SELECT c.criado_em INTO cursor_data
    FROM public.conviteorganizacao c
    WHERE c.id_organizacao = org AND c.id_convite = cursor_id
      AND (destinatario IS NULL OR c.id_usuario = destinatario)
      AND (inicio IS NULL OR c.criado_em >= inicio)
      AND (fim IS NULL OR c.criado_em <= fim)
      AND (filtro_estado IS NULL OR filtro_estado = CASE
        WHEN c.cancelado_em IS NOT NULL THEN 'CANCELADO'
        WHEN c.aceito_em IS NOT NULL THEN 'ACEITO'
        WHEN c.expira_em <= agora THEN 'EXPIRADO'
        ELSE 'PENDENTE' END)
      AND EXISTS (SELECT FROM public.convitepropriedade e
        WHERE e.id_convite = c.id_convite AND e.id_organizacao = org);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Cursor inválido para esta consulta' USING ERRCODE = 'P0400';
    END IF;
  END IF;

  RETURN QUERY
  WITH pagina AS MATERIALIZED (
    SELECT c.*
    FROM public.conviteorganizacao c
    WHERE c.id_organizacao = org
      AND (destinatario IS NULL OR c.id_usuario = destinatario)
      AND (inicio IS NULL OR c.criado_em >= inicio)
      AND (fim IS NULL OR c.criado_em <= fim)
      AND (cursor_data IS NULL OR (c.criado_em <= cursor_data
        AND (c.criado_em < cursor_data OR c.id_convite > cursor_id)))
      AND CASE filtro_estado
        WHEN 'ACEITO' THEN c.aceito_em IS NOT NULL
        WHEN 'CANCELADO' THEN c.cancelado_em IS NOT NULL
        WHEN 'EXPIRADO' THEN c.aceito_em IS NULL AND c.cancelado_em IS NULL AND c.expira_em <= agora
        WHEN 'PENDENTE' THEN c.aceito_em IS NULL AND c.cancelado_em IS NULL AND c.expira_em > agora
        ELSE true END
      AND EXISTS (SELECT FROM public.convitepropriedade e
        WHERE e.id_convite = c.id_convite AND e.id_organizacao = org)
    ORDER BY c.criado_em DESC, c.id_convite
    LIMIT tamanho
  )
  SELECT c.id_convite, c.id_organizacao, c.id_usuario, c.criado_por, c.criado_em, c.expira_em, c.aceito_em,
    c.cancelado_em, c.cancelado_por,
    CASE WHEN c.cancelado_em IS NOT NULL THEN 'CANCELADO'
      WHEN c.aceito_em IS NOT NULL THEN 'ACEITO'
      WHEN c.expira_em <= agora THEN 'EXPIRADO'
      ELSE 'PENDENTE' END,
    escopo.propriedades
  FROM pagina c
  CROSS JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('idPropriedade', p.id_propriedade, 'nome', p.nome, 'cargo', e.cargo)
      ORDER BY p.nome, p.id_propriedade) AS propriedades
    FROM public.convitepropriedade e JOIN public.propriedade p USING (id_propriedade, id_organizacao)
    WHERE e.id_convite = c.id_convite AND e.id_organizacao = org
  ) escopo
  ORDER BY c.criado_em DESC, c.id_convite;
END
$$;

REVOKE ALL ON FUNCTION public.buffs_paginar_convites_emitidos(text, uuid, timestamptz, timestamptz, uuid, integer)
  FROM PUBLIC, buffs_api;
GRANT EXECUTE ON FUNCTION public.buffs_paginar_convites_emitidos(text, uuid, timestamptz, timestamptz, uuid, integer)
  TO buffs_api;
DO $$
DECLARE papel text;
BEGIN
  FOR papel IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','authenticator','service_role') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.buffs_paginar_convites_emitidos(text, uuid, timestamptz, timestamptz, uuid, integer) FROM %I', papel);
  END LOOP;
END
$$;

COMMIT;
