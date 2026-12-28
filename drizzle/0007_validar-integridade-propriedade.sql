-- Executar após a conferência dos dados antigos. Nenhum dado é removido ou transferido.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
  regra record;
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_constraint
    WHERE conrelid = 'public.dadossanitarios'::regclass AND conname = 'fk_escopo_dadossanitarios_animal'
  ) THEN
    RAISE EXCEPTION 'Aplique primeiro a migração 0005 de integridade';
  END IF;
  FOR regra IN
    SELECT rel.relname AS tabela, con.conname AS nome
    FROM pg_constraint AS con
    JOIN pg_class AS rel ON rel.oid = con.conrelid
    JOIN pg_namespace AS nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND NOT con.convalidated
      AND (starts_with(con.conname, 'fk_escopo_') OR starts_with(con.conname, 'ck_escopo_'))
    ORDER BY rel.relname, con.conname
  LOOP
    EXECUTE format('ALTER TABLE public.%I VALIDATE CONSTRAINT %I', regra.tabela, regra.nome);
  END LOOP;
END
$$;

CREATE UNIQUE INDEX ux_bufalo_brinco_propriedade_ativo
ON public.bufalo (id_propriedade, lower(btrim(brinco)))
WHERE deleted_at IS NULL AND btrim(brinco) <> '';

COMMIT;
