BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE public.alertaleitura (
  id_alerta uuid NOT NULL REFERENCES public.alertas ON DELETE CASCADE,
  id_usuario uuid NOT NULL REFERENCES public.usuario ON DELETE CASCADE,
  visto boolean NOT NULL,
  atualizado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (id_alerta, id_usuario)
);
CREATE INDEX idx_alertaleitura_usuario_atualizacao
  ON public.alertaleitura (id_usuario, atualizado_em, id_alerta);

ALTER TABLE public.alertaleitura ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.alertaleitura FROM PUBLIC, buffs_api;
GRANT SELECT, INSERT ON public.alertaleitura TO buffs_api;
GRANT UPDATE (visto, atualizado_em) ON public.alertaleitura TO buffs_api;
CREATE POLICY buffs_api_leitura_do_alerta ON public.alertaleitura TO buffs_api
USING (
  id_usuario = public.buffs_usuario_atual() AND public.buffs_organizacao_atual() IS NOT NULL
  AND EXISTS (SELECT FROM public.alertas a WHERE a.id_alerta = alertaleitura.id_alerta)
)
WITH CHECK (
  id_usuario = public.buffs_usuario_atual() AND public.buffs_organizacao_atual() IS NOT NULL
  AND EXISTS (SELECT FROM public.alertas a WHERE a.id_alerta = alertaleitura.id_alerta AND a.deleted_at IS NULL)
);

DO $$
DECLARE papel text;
BEGIN
  FOR papel IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','authenticator','service_role') LOOP
    EXECUTE format('REVOKE ALL ON public.alertaleitura FROM %I', papel);
  END LOOP;
END
$$;

-- O valor compartilhado anterior não identifica quem leu. As contas começam sem marcação pessoal.
COMMIT;
