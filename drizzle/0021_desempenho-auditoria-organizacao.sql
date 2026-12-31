BEGIN;
SET LOCAL lock_timeout = '5s';

-- A organização da linha deve continuar sendo a organização ativa. A subconsulta
-- permite avaliar o cargo dessa organização uma vez, mesmo em páginas filtradas.
ALTER POLICY buffs_api_le_auditoria_org ON public.auditoriaorganizacao
USING (
  id_organizacao = public.buffs_organizacao_atual()
  AND (SELECT public.buffs_cargo_organizacao(public.buffs_organizacao_atual())) = 'ADMIN'
);

CREATE INDEX idx_auditoria_organizacao_conta_data
  ON public.auditoriaorganizacao (id_organizacao, id_usuario, ocorrido_em DESC, id_evento DESC);

-- Uma linha por propriedade permite percorrer o histórico filtrado na ordem do cursor,
-- inclusive para convites que citam várias propriedades no mesmo evento.
CREATE TABLE public.auditoriapropriedade (
  id_organizacao uuid NOT NULL,
  id_propriedade uuid NOT NULL,
  ocorrido_em timestamptz NOT NULL,
  id_evento uuid NOT NULL REFERENCES public.auditoriaorganizacao ON DELETE CASCADE,
  PRIMARY KEY (id_organizacao, id_propriedade, ocorrido_em, id_evento)
);
CREATE INDEX idx_auditoriapropriedade_evento ON public.auditoriapropriedade (id_evento);
ALTER TABLE public.auditoriapropriedade ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auditoriapropriedade FROM PUBLIC, buffs_api;
GRANT SELECT ON public.auditoriapropriedade TO buffs_api;
CREATE POLICY buffs_api_le_auditoria_propriedade ON public.auditoriapropriedade FOR SELECT TO buffs_api
USING (
  id_organizacao = public.buffs_organizacao_atual()
  AND (SELECT public.buffs_cargo_organizacao(public.buffs_organizacao_atual())) = 'ADMIN'
);

CREATE FUNCTION public.buffs_propriedades_da_auditoria(fazenda uuid, convite jsonb) RETURNS SETOF uuid
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog AS $$
  SELECT fazenda WHERE fazenda IS NOT NULL
  UNION
  SELECT (item->>'idPropriedade')::uuid
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(convite) = 'array' THEN convite ELSE '[]'::jsonb END) item
  WHERE jsonb_typeof(item->'idPropriedade') = 'string'
    AND item->>'idPropriedade' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
$$;

CREATE FUNCTION public.buffs_indexar_propriedades_auditoria() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  INSERT INTO public.auditoriapropriedade (id_organizacao, id_propriedade, ocorrido_em, id_evento)
  SELECT NEW.id_organizacao, fazenda, NEW.ocorrido_em, NEW.id_evento
  FROM public.buffs_propriedades_da_auditoria(NEW.id_propriedade, NEW.propriedades) fazenda;
  RETURN NULL;
END
$$;

-- Bloqueia inserções durante o preenchimento, até a instalação do gatilho.
LOCK TABLE public.auditoriaorganizacao IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO public.auditoriapropriedade (id_organizacao, id_propriedade, ocorrido_em, id_evento)
SELECT a.id_organizacao, fazenda, a.ocorrido_em, a.id_evento
FROM public.auditoriaorganizacao a,
  LATERAL public.buffs_propriedades_da_auditoria(a.id_propriedade, a.propriedades) fazenda;
CREATE TRIGGER buffs_auditoria_indexa_propriedades AFTER INSERT ON public.auditoriaorganizacao
FOR EACH ROW EXECUTE FUNCTION public.buffs_indexar_propriedades_auditoria();

REVOKE ALL ON FUNCTION public.buffs_propriedades_da_auditoria(uuid, jsonb),
  public.buffs_indexar_propriedades_auditoria() FROM PUBLIC, buffs_api;
DO $$
DECLARE
  papel text;
BEGIN
  FOR papel IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','authenticator','service_role') LOOP
    EXECUTE format('REVOKE ALL ON public.auditoriapropriedade FROM %I', papel);
    EXECUTE format('REVOKE ALL ON FUNCTION public.buffs_propriedades_da_auditoria(uuid, jsonb),
      public.buffs_indexar_propriedades_auditoria() FROM %I', papel);
  END LOOP;
END
$$;

COMMIT;
