BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION public.buffs_travar_administracao_organizacao() RETURNS uuid
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
DECLARE
  org uuid := public.buffs_organizacao_atual();
  ator uuid := public.buffs_usuario_atual();
BEGIN
  IF org IS NULL OR ator IS NULL OR public.buffs_cargo_organizacao(org) IS DISTINCT FROM 'ADMIN' THEN
    RAISE EXCEPTION 'Administrador da organização exigido' USING ERRCODE = '42501';
  END IF;

  -- As operações administrativas bloqueiam a organização antes dos membros.
  -- NO KEY UPDATE preserva os locks de referência das chaves estrangeiras.
  PERFORM FROM public.organizacao o WHERE o.id_organizacao = org FOR NO KEY UPDATE;
  PERFORM FROM public.usuarioorganizacao v
  WHERE v.id_organizacao = org AND v.id_usuario = ator AND v.cargo = 'ADMIN' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Administrador da organização exigido' USING ERRCODE = '42501';
  END IF;
  RETURN org;
END
$$;

CREATE FUNCTION public.buffs_alterar_cargo_organizacao(membro uuid, novo_cargo varchar) RETURNS void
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
  -- No próprio rebaixamento, o lock do outro administrador também detecta
  -- uma versão concorrente da linha em REPEATABLE READ.
  IF novo_cargo = 'MEMBRO' AND membro = public.buffs_usuario_atual() THEN
    PERFORM FROM public.usuarioorganizacao v
    WHERE v.id_organizacao = org AND v.cargo = 'ADMIN' AND v.id_usuario <> membro
    ORDER BY v.id_usuario LIMIT 1 FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'A organização deve manter ao menos um administrador' USING ERRCODE = 'P0409';
    END IF;
  END IF;

  UPDATE public.usuarioorganizacao SET cargo = novo_cargo
  WHERE id_organizacao = org AND id_usuario = membro;
END
$$;

CREATE FUNCTION public.buffs_remover_membro_organizacao(membro uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  org uuid := public.buffs_travar_administracao_organizacao();
  cargo_atual varchar;
BEGIN
  IF membro = public.buffs_usuario_atual() THEN
    RAISE EXCEPTION 'O administrador não pode remover o próprio vínculo' USING ERRCODE = '42501';
  END IF;

  SELECT v.cargo INTO cargo_atual FROM public.usuarioorganizacao v
  WHERE v.id_organizacao = org AND v.id_usuario = membro FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Vínculo de organização não encontrado' USING ERRCODE = 'P0002';
  END IF;
  IF cargo_atual <> 'MEMBRO' THEN
    RAISE EXCEPTION 'Não é permitido remover um administrador' USING ERRCODE = '42501';
  END IF;
  DELETE FROM public.usuarioorganizacao WHERE id_organizacao = org AND id_usuario = membro;
END
$$;

REVOKE ALL ON FUNCTION public.buffs_alterar_cargo_organizacao(uuid, varchar),
  public.buffs_remover_membro_organizacao(uuid), public.buffs_travar_administracao_organizacao() FROM PUBLIC, buffs_api;
GRANT EXECUTE ON FUNCTION public.buffs_alterar_cargo_organizacao(uuid, varchar),
  public.buffs_remover_membro_organizacao(uuid) TO buffs_api;
DO $$
DECLARE papel text;
BEGIN
  FOR papel IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','authenticator','service_role') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.buffs_alterar_cargo_organizacao(uuid, varchar),
      public.buffs_remover_membro_organizacao(uuid), public.buffs_travar_administracao_organizacao() FROM %I', papel);
  END LOOP;
END
$$;

COMMIT;
