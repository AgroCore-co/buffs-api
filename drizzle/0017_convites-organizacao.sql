BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.conviteorganizacao (
  id_convite uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_organizacao uuid NOT NULL REFERENCES public.organizacao,
  id_usuario uuid NOT NULL REFERENCES public.usuario,
  criado_por uuid NOT NULL REFERENCES public.usuario,
  criado_em timestamptz NOT NULL DEFAULT now(),
  expira_em timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  aceito_em timestamptz,
  CONSTRAINT uq_convite_organizacao UNIQUE (id_convite, id_organizacao)
);

CREATE UNIQUE INDEX ux_convite_organizacao_pendente
  ON public.conviteorganizacao (id_usuario, id_organizacao) WHERE aceito_em IS NULL;

CREATE TABLE public.convitepropriedade (
  id_convite uuid NOT NULL,
  id_organizacao uuid NOT NULL,
  id_propriedade uuid NOT NULL,
  cargo varchar(50) NOT NULL CHECK (cargo IN ('GERENTE', 'FUNCIONARIO', 'VETERINARIO')),
  PRIMARY KEY (id_convite, id_propriedade),
  CONSTRAINT fk_convitepropriedade_convite FOREIGN KEY (id_convite, id_organizacao)
    REFERENCES public.conviteorganizacao (id_convite, id_organizacao) ON DELETE CASCADE,
  CONSTRAINT fk_convitepropriedade_propriedade FOREIGN KEY (id_propriedade, id_organizacao)
    REFERENCES public.propriedade (id_propriedade, id_organizacao)
);

ALTER TABLE public.conviteorganizacao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.convitepropriedade ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.conviteorganizacao, public.convitepropriedade FROM PUBLIC, buffs_api;

-- Valida a autoridade do emissor no momento da emissão e novamente no aceite.
CREATE FUNCTION public.buffs_validar_escopo_convite(emissor uuid, org uuid, ids uuid[], cargos varchar[]) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  total integer;
BEGIN
  PERFORM 1 FROM public.usuarioorganizacao v
  WHERE v.id_organizacao = org AND v.id_usuario = emissor AND v.cargo = 'ADMIN' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Administrador da organização exigido' USING ERRCODE = '42501';
  END IF;

  -- As operações de administração da fazenda usam lock na mesma linha.
  PERFORM 1 FROM public.propriedade p
  WHERE p.id_organizacao = org AND p.id_propriedade = ANY(ids) AND p.deleted_at IS NULL
  ORDER BY p.id_propriedade FOR SHARE;
  GET DIAGNOSTICS total = ROW_COUNT;
  IF coalesce(cardinality(ids), 0) = 0 OR total <> cardinality(ids) OR EXISTS (
    SELECT FROM unnest(ids, cargos) AS escopo(id, cargo)
    JOIN public.propriedade p ON p.id_propriedade = escopo.id AND p.id_organizacao = org
    WHERE p.id_dono IS DISTINCT FROM emissor
      AND (escopo.cargo = 'GERENTE' OR NOT EXISTS (
        SELECT FROM public.usuariopropriedade v WHERE v.id_propriedade = p.id_propriedade
          AND v.id_organizacao = org AND v.id_usuario = emissor AND v.cargo = 'GERENTE'
      ))
  ) THEN
    RAISE EXCEPTION 'Propriedade ou cargo indisponível para este convite' USING ERRCODE = '42501';
  END IF;
END
$$;
REVOKE ALL ON FUNCTION public.buffs_validar_escopo_convite(uuid, uuid, uuid[], varchar[]) FROM PUBLIC, buffs_api;

CREATE FUNCTION public.buffs_emitir_convite(destinatario uuid, ids uuid[], cargos varchar[])
RETURNS TABLE (id_convite uuid, id_organizacao uuid, expira_em timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  ator uuid := public.buffs_usuario_atual();
  org uuid := public.buffs_organizacao_atual();
  convite public.conviteorganizacao;
BEGIN
  IF ator IS NULL OR org IS NULL OR public.buffs_cargo_organizacao(org) IS DISTINCT FROM 'ADMIN' THEN
    RAISE EXCEPTION 'Administrador da organização exigido' USING ERRCODE = '42501';
  END IF;
  IF destinatario IS NULL OR destinatario = ator
    OR coalesce(cardinality(ids), 0) NOT BETWEEN 1 AND 50
    OR cardinality(cargos) IS DISTINCT FROM cardinality(ids)
    OR EXISTS (SELECT FROM unnest(ids, cargos) AS e(id, cargo)
      WHERE e.id IS NULL OR e.cargo IS NULL OR e.cargo NOT IN ('GERENTE','FUNCIONARIO','VETERINARIO'))
    OR (SELECT count(DISTINCT id) FROM unnest(ids) AS e(id)) <> cardinality(ids)
  THEN
    RAISE EXCEPTION 'Destinatário, propriedades ou cargos inválidos' USING ERRCODE = '22023';
  END IF;

  -- Emissão e aceite usam o mesmo lock na conta destinatária.
  PERFORM 1 FROM public.usuario u WHERE u.id_usuario = destinatario FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Conta não encontrada' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.buffs_validar_escopo_convite(ator, org, ids, cargos);

  DELETE FROM public.conviteorganizacao c
  WHERE c.id_usuario = destinatario AND c.id_organizacao = org
    AND c.aceito_em IS NULL AND c.expira_em <= clock_timestamp();
  IF EXISTS (SELECT FROM public.usuarioorganizacao v WHERE v.id_organizacao = org AND v.id_usuario = destinatario)
    OR EXISTS (SELECT FROM public.conviteorganizacao c
      WHERE c.id_organizacao = org AND c.id_usuario = destinatario AND c.aceito_em IS NULL)
  THEN
    RAISE EXCEPTION 'A conta já tem vínculo ou convite pendente' USING ERRCODE = 'P0409';
  END IF;

  INSERT INTO public.conviteorganizacao (id_organizacao, id_usuario, criado_por)
  VALUES (org, destinatario, ator) RETURNING * INTO convite;
  INSERT INTO public.convitepropriedade (id_convite, id_organizacao, id_propriedade, cargo)
  SELECT convite.id_convite, org, e.id, e.cargo FROM unnest(ids, cargos) AS e(id, cargo);
  RETURN QUERY SELECT convite.id_convite, org, convite.expira_em;
END
$$;

CREATE FUNCTION public.buffs_listar_convites()
RETURNS TABLE (id_convite uuid, id_organizacao uuid, nome_organizacao varchar, expira_em timestamptz, propriedades jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT c.id_convite, c.id_organizacao, o.nome, c.expira_em,
    jsonb_agg(jsonb_build_object('idPropriedade', p.id_propriedade, 'nome', p.nome, 'cargo', e.cargo)
      ORDER BY p.nome, p.id_propriedade)
  FROM public.conviteorganizacao c
  JOIN public.organizacao o USING (id_organizacao)
  JOIN public.convitepropriedade e USING (id_convite, id_organizacao)
  JOIN public.propriedade p USING (id_propriedade, id_organizacao)
  WHERE public.buffs_organizacao_atual() IS NULL AND c.id_usuario = public.buffs_usuario_atual()
    AND c.aceito_em IS NULL AND c.expira_em > statement_timestamp()
  GROUP BY c.id_convite, o.nome
  ORDER BY c.criado_em, c.id_convite
$$;

CREATE FUNCTION public.buffs_aceitar_convite(convite_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  ator uuid := public.buffs_usuario_atual();
  convite public.conviteorganizacao;
  ids uuid[];
  cargos varchar[];
BEGIN
  IF ator IS NULL OR public.buffs_organizacao_atual() IS NOT NULL THEN
    RAISE EXCEPTION 'Aceite exige a identidade da conta destinatária' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.usuario u WHERE u.id_usuario = ator FOR NO KEY UPDATE;
  SELECT c.* INTO convite FROM public.conviteorganizacao c
  WHERE c.id_convite = convite_id AND c.id_usuario = ator FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Convite não encontrado' USING ERRCODE = 'P0002'; END IF;
  IF convite.aceito_em IS NOT NULL THEN
    RAISE EXCEPTION 'Convite já aceito' USING ERRCODE = 'P0409';
  END IF;
  IF convite.expira_em <= clock_timestamp() THEN
    RAISE EXCEPTION 'Convite expirado' USING ERRCODE = 'P0410';
  END IF;

  SELECT array_agg(e.id_propriedade ORDER BY e.id_propriedade), array_agg(e.cargo ORDER BY e.id_propriedade)
  INTO ids, cargos FROM public.convitepropriedade e WHERE e.id_convite = convite_id;
  PERFORM public.buffs_validar_escopo_convite(convite.criado_por, convite.id_organizacao, ids, cargos);

  INSERT INTO public.usuarioorganizacao (id_organizacao, id_usuario, cargo)
  VALUES (convite.id_organizacao, ator, 'MEMBRO') ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RAISE EXCEPTION 'A conta já tem vínculo com a organização' USING ERRCODE = 'P0409'; END IF;
  INSERT INTO public.usuariopropriedade (id_usuario, id_propriedade, id_organizacao, cargo)
  SELECT ator, e.id_propriedade, convite.id_organizacao, e.cargo
  FROM public.convitepropriedade e WHERE e.id_convite = convite_id;
  UPDATE public.conviteorganizacao SET aceito_em = clock_timestamp() WHERE id_convite = convite_id;
  RETURN convite.id_organizacao;
END
$$;

REVOKE ALL ON FUNCTION public.buffs_emitir_convite(uuid, uuid[], varchar[]),
  public.buffs_listar_convites(), public.buffs_aceitar_convite(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buffs_emitir_convite(uuid, uuid[], varchar[]),
  public.buffs_listar_convites(), public.buffs_aceitar_convite(uuid) TO buffs_api;

DO $$
DECLARE
  papel text;
BEGIN
  FOR papel IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'authenticator', 'service_role') LOOP
    EXECUTE format('REVOKE ALL ON public.conviteorganizacao, public.convitepropriedade FROM %I', papel);
    EXECUTE format('REVOKE ALL ON FUNCTION public.buffs_emitir_convite(uuid, uuid[], varchar[]), public.buffs_listar_convites(),
      public.buffs_aceitar_convite(uuid), public.buffs_validar_escopo_convite(uuid, uuid, uuid[], varchar[]) FROM %I', papel);
  END LOOP;
END
$$;

COMMIT;
