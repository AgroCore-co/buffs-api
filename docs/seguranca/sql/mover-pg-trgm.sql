-- O esquema extensions deve existir e constar no search_path dos consumidores.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
ALTER EXTENSION pg_trgm SET SCHEMA extensions;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid = 'public.idx_bufalo_nome_trgm'::regclass AND indisvalid) THEN
    RAISE EXCEPTION 'Índice trigram de búfalo inválido';
  END IF;
  IF extensions.similarity('bufala', 'bufala') <> 1 THEN
    RAISE EXCEPTION 'Função similarity não respondeu como esperado';
  END IF;
END $$;
COMMIT;
