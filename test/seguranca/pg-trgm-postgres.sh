#!/usr/bin/env bash
set -euo pipefail
container="buffs-trgm-test-$$"
trap 'docker rm -f "$container" >/dev/null 2>&1 || true' EXIT
docker run --rm -d --name "$container" -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine >/dev/null
for i in $(seq 1 30); do
  if docker exec "$container" pg_isready -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done
docker exec -i "$container" psql -X -v ON_ERROR_STOP=1 -U postgres <<'SQL'
CREATE SCHEMA extensions;
CREATE EXTENSION pg_trgm WITH SCHEMA public;
CREATE TABLE public.bufalo(nome text);
CREATE INDEX idx_bufalo_nome_trgm ON public.bufalo USING gin(nome gin_trgm_ops);
INSERT INTO public.bufalo VALUES ('bufala teste');
ALTER EXTENSION pg_trgm SET SCHEMA extensions;
DO $$ BEGIN
  IF extensions.similarity('bufala','bufala') <> 1 THEN RAISE EXCEPTION 'similaridade incorreta'; END IF;
  IF NOT (SELECT indisvalid FROM pg_index WHERE indexrelid='public.idx_bufalo_nome_trgm'::regclass) THEN RAISE EXCEPTION 'índice inválido'; END IF;
  IF (SELECT count(*) FROM public.bufalo WHERE nome LIKE '%bufala%') <> 1 THEN RAISE EXCEPTION 'busca incorreta'; END IF;
END $$;
SET enable_seqscan = off;
EXPLAIN SELECT * FROM public.bufalo WHERE nome LIKE '%bufala%';
SQL
