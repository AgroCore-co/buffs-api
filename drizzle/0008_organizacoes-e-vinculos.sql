BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.organizacao (
  id_organizacao uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome varchar(120) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.usuarioorganizacao (
  id_organizacao uuid NOT NULL REFERENCES public.organizacao,
  id_usuario uuid NOT NULL REFERENCES public.usuario,
  cargo varchar(20) NOT NULL CHECK (cargo IN ('ADMIN', 'MEMBRO')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id_organizacao, id_usuario)
);
CREATE INDEX idx_usuarioorganizacao_usuario ON public.usuarioorganizacao (id_usuario, id_organizacao);

ALTER TABLE public.propriedade ADD COLUMN id_organizacao uuid;
ALTER TABLE public.endereco ADD COLUMN id_criador uuid REFERENCES public.usuario (id_usuario);

-- Proprietários com várias fazendas continuam na mesma organização.
-- Uma fazenda sem dono fica em organização própria, sem ganhar membros por suposição.
CREATE TEMP TABLE mapa_organizacao_fase2 ON COMMIT DROP AS
SELECT gen_random_uuid() AS id_organizacao, fonte.id_dono, fonte.id_sem_dono, fonte.nome
FROM (
  SELECT id_dono, NULL::uuid AS id_sem_dono, min(nome) AS nome
  FROM public.propriedade WHERE id_dono IS NOT NULL GROUP BY id_dono
  UNION ALL
  SELECT NULL::uuid, id_propriedade, nome FROM public.propriedade WHERE id_dono IS NULL
) fonte;

INSERT INTO public.organizacao (id_organizacao, nome)
SELECT id_organizacao, COALESCE(NULLIF(btrim(nome), ''), 'Organização inicial') FROM mapa_organizacao_fase2;

INSERT INTO public.usuarioorganizacao (id_organizacao, id_usuario, cargo)
SELECT id_organizacao, id_dono, 'ADMIN' FROM mapa_organizacao_fase2 WHERE id_dono IS NOT NULL;

UPDATE public.propriedade AS p
SET id_organizacao = mapa.id_organizacao
FROM mapa_organizacao_fase2 mapa
WHERE p.id_dono = mapa.id_dono OR p.id_propriedade = mapa.id_sem_dono;

INSERT INTO public.usuarioorganizacao (id_organizacao, id_usuario, cargo)
SELECT DISTINCT p.id_organizacao, v.id_usuario, 'MEMBRO'
FROM public.usuariopropriedade v JOIN public.propriedade p USING (id_propriedade)
ON CONFLICT DO NOTHING;

ALTER TABLE public.propriedade
  ALTER COLUMN id_organizacao SET NOT NULL,
  ADD CONSTRAINT uq_propriedade_organizacao UNIQUE (id_propriedade, id_organizacao),
  ADD CONSTRAINT fk_propriedade_organizacao FOREIGN KEY (id_organizacao) REFERENCES public.organizacao,
  ADD CONSTRAINT fk_propriedade_dono_organizacao FOREIGN KEY (id_organizacao, id_dono)
    REFERENCES public.usuarioorganizacao (id_organizacao, id_usuario);

ALTER TABLE public.usuariopropriedade ADD COLUMN id_organizacao uuid;
UPDATE public.usuariopropriedade AS v SET id_organizacao = p.id_organizacao
FROM public.propriedade p WHERE v.id_propriedade = p.id_propriedade;

ALTER TABLE public.usuariopropriedade
  ALTER COLUMN id_organizacao SET NOT NULL,
  ADD CONSTRAINT fk_vinculo_propriedade_organizacao FOREIGN KEY (id_propriedade, id_organizacao)
    REFERENCES public.propriedade (id_propriedade, id_organizacao),
  ADD CONSTRAINT fk_vinculo_usuario_organizacao FOREIGN KEY (id_organizacao, id_usuario)
    REFERENCES public.usuarioorganizacao (id_organizacao, id_usuario) ON DELETE CASCADE;

CREATE INDEX idx_propriedade_organizacao ON public.propriedade (id_organizacao);
CREATE INDEX idx_usuariopropriedade_membro_org ON public.usuariopropriedade (id_organizacao, id_usuario);

CREATE FUNCTION public.buffs_impedir_transferencia_organizacao() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.id_organizacao IS DISTINCT FROM OLD.id_organizacao THEN
    RAISE EXCEPTION 'A organização da propriedade não pode ser alterada' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
REVOKE EXECUTE ON FUNCTION public.buffs_impedir_transferencia_organizacao() FROM PUBLIC;
CREATE TRIGGER buffs_organizacao_imutavel BEFORE UPDATE OF id_organizacao ON public.propriedade
FOR EACH ROW EXECUTE FUNCTION public.buffs_impedir_transferencia_organizacao();

ALTER TABLE public.organizacao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usuarioorganizacao ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.organizacao, public.usuarioorganizacao FROM PUBLIC;

DO $$
DECLARE papel text;
BEGIN
  FOR papel IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON public.organizacao, public.usuarioorganizacao FROM %I', papel);
    IF has_table_privilege(papel, 'public.organizacao', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
      OR has_table_privilege(papel, 'public.usuarioorganizacao', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') THEN
      RAISE EXCEPTION 'Privilégio herdado indevido em organizações para %', papel;
    END IF;
  END LOOP;
END
$$;

GRANT SELECT, INSERT ON public.organizacao TO buffs_api;
-- UPDATE também permite SELECT FOR UPDATE durante alterações concorrentes de vínculos.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.usuarioorganizacao TO buffs_api;
CREATE POLICY buffs_api_operacao ON public.organizacao TO buffs_api USING (true) WITH CHECK (true);
CREATE POLICY buffs_api_operacao ON public.usuarioorganizacao TO buffs_api USING (true) WITH CHECK (true);

COMMIT;
