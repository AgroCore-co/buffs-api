BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.auditoriaorganizacao
  DROP CONSTRAINT auditoriaorganizacao_tipo_check,
  ADD CONSTRAINT auditoriaorganizacao_tipo_check CHECK (tipo IN (
    'CONVITE_EMITIDO', 'CONVITE_ACEITO', 'CONVITE_CANCELADO',
    'VINCULO_ORGANIZACAO_CRIADO', 'VINCULO_ORGANIZACAO_REVOGADO', 'CARGO_ORGANIZACAO_ALTERADO',
    'VINCULO_PROPRIEDADE_CRIADO', 'VINCULO_PROPRIEDADE_REVOGADO', 'CARGO_PROPRIEDADE_ALTERADO',
    'TITULARIDADE_PROPRIEDADE_TRANSFERIDA', 'PROPRIEDADE_RESTAURADA'
  ));

CREATE FUNCTION public.buffs_remover_propriedade(fazenda uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  org uuid := public.buffs_travar_organizacao_ativa();
  ator uuid := public.buffs_usuario_atual();
  agora timestamptz := clock_timestamp();
BEGIN
  UPDATE public.propriedade SET deleted_at = agora, updated_at = agora
  WHERE id_propriedade = fazenda AND id_organizacao = org AND id_dono = ator AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Propriedade ativa não encontrada para o titular' USING ERRCODE = 'P0002';
  END IF;
END
$$;

CREATE FUNCTION public.buffs_restaurar_propriedade(fazenda uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  org uuid := public.buffs_travar_administracao_organizacao();
  ator uuid := public.buffs_usuario_atual();
  titular_atual uuid;
  removida_em timestamptz;
BEGIN
  -- A transferência de titularidade usa a mesma ordem de bloqueio.
  SELECT p.id_dono, p.deleted_at INTO titular_atual, removida_em FROM public.propriedade p
  WHERE p.id_propriedade = fazenda AND p.id_organizacao = org FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Propriedade não encontrada na organização' USING ERRCODE = 'P0002';
  END IF;
  IF titular_atual IS DISTINCT FROM ator THEN
    RAISE EXCEPTION 'A restauração exige o titular atual' USING ERRCODE = '42501';
  END IF;
  IF removida_em IS NULL THEN RETURN; END IF;

  UPDATE public.propriedade SET deleted_at = NULL, updated_at = clock_timestamp()
  WHERE id_propriedade = fazenda AND id_organizacao = org;

  INSERT INTO public.auditoriaorganizacao (id_organizacao, tipo, id_ator, id_usuario, id_propriedade)
  VALUES (org, 'PROPRIEDADE_RESTAURADA', ator, titular_atual, fazenda);
END
$$;

-- O papel da API altera o estado de remoção apenas pelos dois fluxos validados.
REVOKE UPDATE (deleted_at) ON public.propriedade FROM buffs_api;
REVOKE ALL ON FUNCTION public.buffs_remover_propriedade(uuid), public.buffs_restaurar_propriedade(uuid)
  FROM PUBLIC, buffs_api;
GRANT EXECUTE ON FUNCTION public.buffs_remover_propriedade(uuid), public.buffs_restaurar_propriedade(uuid) TO buffs_api;
DO $$
DECLARE papel text;
BEGIN
  FOR papel IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','authenticator','service_role') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.buffs_remover_propriedade(uuid),
      public.buffs_restaurar_propriedade(uuid) FROM %I', papel);
  END LOOP;
END
$$;

COMMIT;
