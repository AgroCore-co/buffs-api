BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.auditoriaorganizacao (
  id_evento uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  id_organizacao uuid NOT NULL,
  tipo varchar(40) NOT NULL CHECK (tipo IN (
    'CONVITE_EMITIDO', 'CONVITE_ACEITO', 'CONVITE_CANCELADO',
    'VINCULO_ORGANIZACAO_CRIADO', 'VINCULO_ORGANIZACAO_REVOGADO', 'CARGO_ORGANIZACAO_ALTERADO',
    'VINCULO_PROPRIEDADE_CRIADO', 'VINCULO_PROPRIEDADE_REVOGADO', 'CARGO_PROPRIEDADE_ALTERADO'
  )),
  id_ator uuid,
  id_usuario uuid NOT NULL,
  id_propriedade uuid,
  id_convite uuid,
  cargo_anterior varchar(50),
  cargo_novo varchar(50),
  propriedades jsonb,
  ocorrido_em timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX idx_auditoria_organizacao_data
  ON public.auditoriaorganizacao (id_organizacao, ocorrido_em DESC, id_evento DESC);

ALTER TABLE public.auditoriaorganizacao ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auditoriaorganizacao FROM PUBLIC, buffs_api;
GRANT SELECT ON public.auditoriaorganizacao TO buffs_api;
CREATE POLICY buffs_api_le_auditoria_org ON public.auditoriaorganizacao FOR SELECT TO buffs_api
USING (
  id_organizacao = public.buffs_organizacao_atual()
  AND public.buffs_cargo_organizacao(id_organizacao) = 'ADMIN'
);

CREATE FUNCTION public.buffs_auditar_convite() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  acao varchar;
  ator uuid;
  instante timestamptz;
  fazendas jsonb;
BEGIN
  IF TG_OP = 'INSERT' THEN
    acao := 'CONVITE_EMITIDO';
    ator := NEW.criado_por;
    instante := NEW.criado_em;
  ELSIF OLD.aceito_em IS NULL AND NEW.aceito_em IS NOT NULL THEN
    acao := 'CONVITE_ACEITO';
    ator := NEW.id_usuario;
    instante := NEW.aceito_em;
  ELSIF OLD.cancelado_em IS NULL AND NEW.cancelado_em IS NOT NULL THEN
    acao := 'CONVITE_CANCELADO';
    ator := NEW.cancelado_por;
    instante := NEW.cancelado_em;
  ELSE
    RETURN NULL;
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('idPropriedade', p.id_propriedade, 'cargo', p.cargo)
    ORDER BY p.id_propriedade), '[]'::jsonb)
  INTO fazendas FROM public.convitepropriedade p
  WHERE p.id_convite = NEW.id_convite AND p.id_organizacao = NEW.id_organizacao;
  INSERT INTO public.auditoriaorganizacao (id_organizacao, tipo, id_ator, id_usuario, id_convite, propriedades, ocorrido_em)
  VALUES (NEW.id_organizacao, acao, ator, NEW.id_usuario, NEW.id_convite, fazendas, instante);
  RETURN NULL;
END
$$;

-- A emissão grava as propriedades depois do cabeçalho, na mesma transação.
CREATE CONSTRAINT TRIGGER buffs_auditoria_convite
AFTER INSERT OR UPDATE OF aceito_em, cancelado_em ON public.conviteorganizacao
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.buffs_auditar_convite();

CREATE FUNCTION public.buffs_auditar_vinculos_organizacao() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  escopo text;
  fazenda uuid;
  acao text;
BEGIN
  IF TG_TABLE_NAME = 'usuariopropriedade' THEN
    escopo := 'PROPRIEDADE';
    fazenda := coalesce(NEW.id_propriedade, OLD.id_propriedade);
  ELSE
    escopo := 'ORGANIZACAO';
  END IF;
  IF TG_OP = 'INSERT' THEN
    acao := 'VINCULO_' || escopo || '_CRIADO';
  ELSIF TG_OP = 'DELETE' THEN
    acao := 'VINCULO_' || escopo || '_REVOGADO';
  ELSIF OLD.cargo IS DISTINCT FROM NEW.cargo THEN
    acao := 'CARGO_' || escopo || '_ALTERADO';
  ELSE
    RETURN NULL;
  END IF;

  INSERT INTO public.auditoriaorganizacao (
    id_organizacao, tipo, id_ator, id_usuario, id_propriedade, cargo_anterior, cargo_novo
  ) VALUES (
    coalesce(NEW.id_organizacao, OLD.id_organizacao), acao, public.buffs_usuario_atual(),
    coalesce(NEW.id_usuario, OLD.id_usuario), fazenda, OLD.cargo, NEW.cargo
  );
  RETURN NULL;
END
$$;

CREATE TRIGGER buffs_auditoria_membro
AFTER INSERT OR UPDATE OF cargo OR DELETE ON public.usuarioorganizacao
FOR EACH ROW EXECUTE FUNCTION public.buffs_auditar_vinculos_organizacao();
CREATE TRIGGER buffs_auditoria_propriedade
AFTER INSERT OR UPDATE OF cargo OR DELETE ON public.usuariopropriedade
FOR EACH ROW EXECUTE FUNCTION public.buffs_auditar_vinculos_organizacao();

REVOKE ALL ON FUNCTION public.buffs_auditar_convite(), public.buffs_auditar_vinculos_organizacao() FROM PUBLIC, buffs_api;
DO $$
DECLARE
  papel text;
BEGIN
  FOR papel IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','authenticator','service_role') LOOP
    EXECUTE format('REVOKE ALL ON public.auditoriaorganizacao FROM %I', papel);
    EXECUTE format('REVOKE ALL ON FUNCTION public.buffs_auditar_convite(), public.buffs_auditar_vinculos_organizacao() FROM %I', papel);
  END LOOP;
END
$$;

COMMIT;
