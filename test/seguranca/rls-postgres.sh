#!/usr/bin/env bash
set -euo pipefail
# Banco temporário isolado; não usa DATABASE_URL nem dados reais.
container="buffs-rls-test-$$"
root="$(cd "$(dirname "$0")/../.." && pwd)"
cleanup() { docker rm -f "$container" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run --rm -d --name "$container" -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine >/dev/null
for i in $(seq 1 30); do
  if docker exec "$container" pg_isready -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done
psql=(docker exec -i "$container" psql -X -v ON_ERROR_STOP=1 -U postgres)
"${psql[@]}" <<'SQL'
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
DO $$ DECLARE n text; BEGIN
  FOREACH n IN ARRAY ARRAY['alertas','alimentacaodef','alimregistro','bufalo','ciclolactacao','coleta','dadoslactacao','dadosreproducao','dadossanitarios','dadoszootecnicos','endereco','estoqueleite','etl_jobs','grupo','industria','lote','materialgenetico','medicacoes','movlote','propriedade','raca','usuario','usuariopropriedade'] LOOP
    EXECUTE format('CREATE TABLE public.%I (id integer)', n);
    EXECUTE format('GRANT ALL ON public.%I TO authenticated', n);
  END LOOP;
END $$;
DO $$ DECLARE n text; BEGIN
  FOREACH n IN ARRAY ARRAY['generate_possible_discard_milk','generate_optimal_milk','generate_discard_milk','generate_medium_milk','generate_good_milk'] LOOP
    EXECUTE format('CREATE FUNCTION public.%I() RETURNS numeric LANGUAGE sql AS $f$ SELECT round(random()::numeric, 2) $f$', n);
  END LOOP;
END $$;
INSERT INTO public.bufalo VALUES (1);
SQL
"${psql[@]}" < "$root/docs/seguranca/sql/conter-data-api.sql"
"${psql[@]}" <<'SQL'
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND NOT c.relrowsecurity) THEN RAISE EXCEPTION 'Tabela sem RLS'; END IF;
  IF has_table_privilege('authenticated', 'public.bufalo', 'SELECT') OR has_table_privilege('authenticated', 'public.bufalo', 'TRUNCATE') THEN RAISE EXCEPTION 'Privilégio indevido'; END IF;
  IF (SELECT count(*) FROM public.bufalo) <> 1 THEN RAISE EXCEPTION 'Conexão privilegiada perdeu acesso'; END IF;
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'generate%milk' AND p.proconfig @> ARRAY['search_path=pg_catalog']) <> 5 THEN RAISE EXCEPTION 'search_path ausente'; END IF;
END $$;
SET ROLE authenticated;
DO $$ BEGIN
  BEGIN PERFORM * FROM public.bufalo; RAISE EXCEPTION 'Leitura indevida'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN TRUNCATE public.bufalo; RAISE EXCEPTION 'TRUNCATE indevido'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SQL
# Um privilégio herdado de PUBLIC deve impedir a aplicação completa.
"${psql[@]}" <<'SQL'
ALTER TABLE public.bufalo DISABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.bufalo TO PUBLIC;
SQL
if "${psql[@]}" < "$root/docs/seguranca/sql/conter-data-api.sql" >/dev/null 2>&1; then
  echo 'ERRO: privilégio herdado deveria abortar a transação' >&2; exit 1
fi
"${psql[@]}" <<'SQL'
DO $$ BEGIN
  IF (SELECT relrowsecurity FROM pg_class WHERE oid='public.bufalo'::regclass) THEN RAISE EXCEPTION 'Transação não foi revertida'; END IF;
END $$;
SQL
echo 'Testes de contenção concluídos.'
