BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION public.buffs_travar_organizacao_ativa() RETURNS uuid
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  org uuid := public.buffs_organizacao_atual();
BEGIN
  IF org IS NULL OR public.buffs_usuario_atual() IS NULL THEN
    RAISE EXCEPTION 'Identidade e organização ativa exigidas' USING ERRCODE = '42501';
  END IF;

  -- Mantém a mesma ordem de bloqueio entre saída, troca de cargo e revogação.
  PERFORM FROM public.organizacao o WHERE o.id_organizacao = org FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Organização ativa indisponível' USING ERRCODE = '42501';
  END IF;
  RETURN org;
END
$$;

CREATE OR REPLACE FUNCTION public.buffs_travar_administracao_organizacao() RETURNS uuid
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  org uuid := public.buffs_organizacao_atual();
  ator uuid := public.buffs_usuario_atual();
BEGIN
  IF org IS NULL OR ator IS NULL OR public.buffs_cargo_organizacao(org) IS DISTINCT FROM 'ADMIN' THEN
    RAISE EXCEPTION 'Administrador da organização exigido' USING ERRCODE = '42501';
  END IF;
  org := public.buffs_travar_organizacao_ativa();

  PERFORM FROM public.usuarioorganizacao v
  WHERE v.id_organizacao = org AND v.id_usuario = ator AND v.cargo = 'ADMIN' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Administrador da organização exigido' USING ERRCODE = '42501';
  END IF;
  RETURN org;
END
$$;

CREATE FUNCTION public.buffs_exigir_outro_admin(org uuid, membro uuid) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  -- Chamadores já detêm o lock da organização. Bloquear a outra linha também
  -- detecta alterações concorrentes sob REPEATABLE READ.
  PERFORM FROM public.usuarioorganizacao v
  WHERE v.id_organizacao = org AND v.cargo = 'ADMIN' AND v.id_usuario <> membro
  ORDER BY v.id_usuario LIMIT 1 FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'A organização deve manter ao menos um administrador' USING ERRCODE = 'P0409';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.buffs_alterar_cargo_organizacao(membro uuid, novo_cargo varchar) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  org uuid := public.buffs_travar_administracao_organizacao();
  anterior varchar;
BEGIN
  IF novo_cargo IS NULL OR novo_cargo NOT IN ('ADMIN', 'MEMBRO') THEN
    RAISE EXCEPTION 'Cargo de organização inválido' USING ERRCODE = '22023';
  END IF;

  SELECT v.cargo INTO anterior FROM public.usuarioorganizacao v
  WHERE v.id_organizacao = org AND v.id_usuario = membro FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vínculo de organização não encontrado' USING ERRCODE = 'P0002';
  END IF;
  IF anterior = novo_cargo THEN RETURN; END IF;

  -- Ao rebaixar outra pessoa, o ator já é um administrador bloqueado.
  IF novo_cargo = 'MEMBRO' AND membro = public.buffs_usuario_atual() THEN
    PERFORM public.buffs_exigir_outro_admin(org, membro);
  END IF;

  UPDATE public.usuarioorganizacao SET cargo = novo_cargo
  WHERE id_organizacao = org AND id_usuario = membro;
END
$$;

CREATE FUNCTION public.buffs_sair_organizacao() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  ator uuid := public.buffs_usuario_atual();
  org uuid;
  cargo_atual varchar;
  restricao text;
BEGIN
  IF public.buffs_cargo_organizacao(public.buffs_organizacao_atual()) IS NULL THEN
    RAISE EXCEPTION 'Vínculo de organização exigido' USING ERRCODE = '42501';
  END IF;
  org := public.buffs_travar_organizacao_ativa();

  -- FOR UPDATE impede que uma nova titularidade referencie este vínculo
  -- entre a checagem da propriedade e a exclusão.
  SELECT v.cargo INTO cargo_atual FROM public.usuarioorganizacao v
  WHERE v.id_organizacao = org AND v.id_usuario = ator FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vínculo de organização não encontrado' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (SELECT FROM public.propriedade p WHERE p.id_organizacao = org AND p.id_dono = ator) THEN
    RAISE EXCEPTION 'A conta ainda é titular de propriedade nesta organização' USING ERRCODE = 'P0412';
  END IF;
  IF cargo_atual = 'ADMIN' THEN
    PERFORM public.buffs_exigir_outro_admin(org, ator);
  END IF;

  -- A exclusão mantém as cascatas e os gatilhos de auditoria existentes.
  DELETE FROM public.usuarioorganizacao WHERE id_organizacao = org AND id_usuario = ator;
EXCEPTION WHEN foreign_key_violation THEN
  GET STACKED DIAGNOSTICS restricao = CONSTRAINT_NAME;
  IF restricao = 'fk_propriedade_dono_organizacao' THEN
    RAISE EXCEPTION 'A conta ainda é titular de propriedade nesta organização' USING ERRCODE = 'P0412';
  END IF;
  RAISE;
END
$$;

REVOKE ALL ON FUNCTION public.buffs_travar_organizacao_ativa(), public.buffs_exigir_outro_admin(uuid, uuid),
  public.buffs_sair_organizacao() FROM PUBLIC, buffs_api;
GRANT EXECUTE ON FUNCTION public.buffs_sair_organizacao() TO buffs_api;
DO $$
DECLARE papel text;
BEGIN
  FOR papel IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','authenticator','service_role') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.buffs_travar_organizacao_ativa(), public.buffs_exigir_outro_admin(uuid, uuid),
      public.buffs_sair_organizacao() FROM %I', papel);
  END LOOP;
END
$$;

COMMIT;
