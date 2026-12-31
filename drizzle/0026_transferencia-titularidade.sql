BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.auditoriaorganizacao
  ADD COLUMN id_titular_anterior uuid,
  DROP CONSTRAINT auditoriaorganizacao_tipo_check,
  ADD CONSTRAINT auditoriaorganizacao_tipo_check CHECK (tipo IN (
    'CONVITE_EMITIDO', 'CONVITE_ACEITO', 'CONVITE_CANCELADO',
    'VINCULO_ORGANIZACAO_CRIADO', 'VINCULO_ORGANIZACAO_REVOGADO', 'CARGO_ORGANIZACAO_ALTERADO',
    'VINCULO_PROPRIEDADE_CRIADO', 'VINCULO_PROPRIEDADE_REVOGADO', 'CARGO_PROPRIEDADE_ALTERADO',
    'TITULARIDADE_PROPRIEDADE_TRANSFERIDA'
  )),
  ADD CONSTRAINT auditoriaorganizacao_titularidade_check CHECK (
    tipo <> 'TITULARIDADE_PROPRIEDADE_TRANSFERIDA'
    OR (id_propriedade IS NOT NULL AND id_titular_anterior IS NOT NULL AND id_titular_anterior <> id_usuario)
  );

CREATE FUNCTION public.buffs_transferir_titularidade(fazenda uuid, novo_titular uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  org uuid := public.buffs_travar_administracao_organizacao();
  ator uuid := public.buffs_usuario_atual();
  titular_atual uuid;
BEGIN
  SELECT p.id_dono INTO titular_atual FROM public.propriedade p
  WHERE p.id_propriedade = fazenda AND p.id_organizacao = org FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Propriedade não encontrada na organização' USING ERRCODE = 'P0002';
  END IF;
  IF titular_atual IS DISTINCT FROM ator THEN
    RAISE EXCEPTION 'A transferência exige o titular atual' USING ERRCODE = '42501';
  END IF;
  IF novo_titular = titular_atual THEN RETURN; END IF;

  PERFORM FROM public.usuarioorganizacao v
  WHERE v.id_organizacao = org AND v.id_usuario = novo_titular FOR KEY SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Novo titular sem vínculo na organização' USING ERRCODE = 'P0404';
  END IF;

  UPDATE public.propriedade SET id_dono = novo_titular, updated_at = clock_timestamp()
  WHERE id_propriedade = fazenda AND id_organizacao = org;

  INSERT INTO public.auditoriaorganizacao
    (id_organizacao, tipo, id_ator, id_usuario, id_propriedade, id_titular_anterior)
  VALUES (org, 'TITULARIDADE_PROPRIEDADE_TRANSFERIDA', ator, novo_titular, fazenda, titular_atual);
END
$$;

REVOKE ALL ON FUNCTION public.buffs_transferir_titularidade(uuid, uuid) FROM PUBLIC, buffs_api;
GRANT EXECUTE ON FUNCTION public.buffs_transferir_titularidade(uuid, uuid) TO buffs_api;
DO $$
DECLARE papel text;
BEGIN
  FOR papel IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','authenticator','service_role') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.buffs_transferir_titularidade(uuid, uuid) FROM %I', papel);
  END LOOP;
END
$$;

COMMIT;
