#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
modo="${1:-}"
if [[ $# -gt 1 || ( -n "$modo" && "$modo" != --com-api && "$modo" != --ensaio-migracao ) ]]; then
  echo 'Uso: bash test/seguranca/integridade-e-papel-api-postgres.sh [--com-api|--ensaio-migracao]' >&2
  exit 2
fi

opcoes_docker=(-e POSTGRES_HOST_AUTH_METHOD=trust)
senha_postgres=''
if [[ -n "$modo" ]]; then
  senha_postgres="$(node -p "require('node:crypto').randomBytes(24).toString('hex')")"
  opcoes_docker=(-e POSTGRES_PASSWORD --publish 127.0.0.1::5432)
fi

container=''
cleanup() {
  if [[ -n "$container" ]]; then
    docker stop "$container" >/dev/null
  fi
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

echo 'Iniciando PostgreSQL 17 descartável.'
container="$(POSTGRES_PASSWORD="$senha_postgres" docker run --rm --detach \
  --name "buffs-integridade-$$" "${opcoes_docker[@]}" postgres:17-alpine)"
pronto=false
for _ in $(seq 1 30); do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then
    pronto=true
    break
  fi
  sleep 1
done
if [[ "$pronto" == false ]]; then
  echo 'O PostgreSQL descartável não aceitou conexões dentro do prazo.' >&2
  docker logs "$container" >&2
  exit 1
fi
psql=(docker exec -i "$container" psql -X -v ON_ERROR_STOP=1 -U postgres)

"${psql[@]}" <<'SQL'
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE authenticator NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE legado NOLOGIN;
GRANT legado TO authenticated;
CREATE TABLE propriedade (
  id_propriedade uuid PRIMARY KEY, id_dono uuid, nome varchar(100), id_endereco uuid,
  p_abcb boolean, tipo_manejo varchar, updated_at timestamptz, deleted_at timestamptz
);
CREATE TABLE grupo (id_grupo uuid PRIMARY KEY, id_propriedade uuid);
CREATE TABLE lote (id_lote uuid PRIMARY KEY, id_propriedade uuid, id_grupo uuid);
CREATE TABLE industria (id_industria uuid PRIMARY KEY, id_propriedade uuid);
CREATE TABLE medicacoes (id_medicacao uuid PRIMARY KEY, id_propriedade uuid);
CREATE TABLE alimentacaodef (id_aliment_def uuid PRIMARY KEY, id_propriedade uuid);
CREATE TABLE bufalo (
  id_bufalo uuid PRIMARY KEY, id_propriedade uuid, id_grupo uuid, id_pai uuid, id_mae uuid,
  id_pai_semen uuid, id_mae_ovulo uuid, brinco text, deleted_at timestamptz,
  status boolean, dt_nascimento timestamptz, created_at timestamptz, updated_at timestamptz
);
CREATE TABLE materialgenetico (id_material uuid PRIMARY KEY, id_propriedade uuid, id_bufalo_origem uuid);
CREATE TABLE ciclolactacao (id_ciclo_lactacao uuid PRIMARY KEY, id_propriedade uuid, id_bufala uuid);
CREATE TABLE alertas (
  id_alerta uuid PRIMARY KEY, id_propriedade uuid, animal_id uuid,
  prioridade varchar(20) NOT NULL, created_at timestamptz, updated_at timestamptz, data_alerta timestamptz
);
CREATE TABLE coleta (id_coleta uuid PRIMARY KEY, id_propriedade uuid, id_industria uuid);
CREATE TABLE movlote (id_movimento uuid PRIMARY KEY, id_propriedade uuid, id_grupo uuid, id_lote_atual uuid, id_lote_anterior uuid);
CREATE TABLE dadoslactacao (id_lact uuid PRIMARY KEY, id_propriedade uuid, id_bufala uuid, id_ciclo_lactacao uuid);
CREATE TABLE dadosreproducao (
  id_reproducao uuid PRIMARY KEY, id_propriedade uuid, id_bufala uuid, id_bufalo uuid,
  id_semen uuid, id_ovulo uuid, status varchar(20), deleted_at timestamptz
);
CREATE TABLE dadossanitarios (id_sanit uuid PRIMARY KEY, id_bufalo uuid, id_medicao uuid);
CREATE TABLE alimregistro (id_registro uuid PRIMARY KEY, id_propriedade uuid, id_grupo uuid, id_aliment_def uuid);
CREATE TABLE estoqueleite (id_estoque uuid PRIMARY KEY, id_propriedade uuid);
CREATE TABLE dadoszootecnicos (id_zootec uuid PRIMARY KEY, id_bufalo uuid REFERENCES bufalo);
CREATE TABLE endereco (
  id_endereco uuid PRIMARY KEY, pais varchar, estado varchar, cidade varchar, bairro varchar, rua varchar,
  cep varchar, numero varchar, ponto_referencia varchar
);
CREATE TABLE raca (id_raca uuid PRIMARY KEY);
CREATE TABLE usuario (id_usuario uuid PRIMARY KEY, cargo varchar, id_endereco uuid);
CREATE TABLE usuariopropriedade (id_usuario uuid, id_propriedade uuid, PRIMARY KEY(id_usuario, id_propriedade));
CREATE TABLE etl_jobs (id uuid PRIMARY KEY);
CREATE TABLE fora_da_lista (id uuid PRIMARY KEY);

INSERT INTO grupo VALUES ('a0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001');
INSERT INTO bufalo (id_bufalo, id_propriedade, id_grupo, brinco) VALUES
  ('b0000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001',' ABC-1 '),
  ('b0000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002','a0000000-0000-4000-8000-000000000001','ABC-1');
INSERT INTO medicacoes VALUES
  ('c0000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001'),
  ('c0000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000002');
INSERT INTO dadossanitarios VALUES
  ('d0000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-000000000001');
INSERT INTO ciclolactacao VALUES
  ('e0000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001');
SQL

for migracao in "$root"/drizzle/000[0-3]_*.sql; do
  "${psql[@]}" < "$migracao"
done
"${psql[@]}" < "$root/drizzle/0004_cargos-por-propriedade.sql"
"${psql[@]}" < "$root/drizzle/0005_integridade-vinculos-propriedade.sql"

"${psql[@]}" <<'SQL'
DO $$
DECLARE
  a uuid := '00000000-0000-4000-8000-000000000001';
  b uuid := '00000000-0000-4000-8000-000000000002';
  animal_a uuid := 'b0000000-0000-4000-8000-000000000001';
  animal_b uuid := 'b0000000-0000-4000-8000-000000000002';
  med_a uuid := 'c0000000-0000-4000-8000-000000000001';
  med_b uuid := 'c0000000-0000-4000-8000-000000000002';
  ciclo_a uuid := 'e0000000-0000-4000-8000-000000000001';
BEGIN
  IF (SELECT id_propriedade FROM dadossanitarios WHERE id_bufalo = animal_a) IS DISTINCT FROM a
    THEN RAISE EXCEPTION 'Migração não derivou o escopo sanitário antigo'; END IF;
  IF (SELECT id_grupo FROM bufalo WHERE id_bufalo = animal_b) IS NULL
    THEN RAISE EXCEPTION 'Migração alterou vínculo legado'; END IF;

  INSERT INTO dadossanitarios VALUES (gen_random_uuid(), animal_a, med_a, b);
  IF EXISTS (SELECT FROM dadossanitarios WHERE id_bufalo = animal_a AND id_propriedade IS DISTINCT FROM a)
    THEN RAISE EXCEPTION 'Escopo sanitário recebido sobrepôs o escopo do animal'; END IF;

  BEGIN
    INSERT INTO dadossanitarios VALUES (gen_random_uuid(), animal_a, med_b, b);
    RAISE EXCEPTION 'Medicação de outra propriedade aceita';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    UPDATE medicacoes SET id_propriedade = b WHERE id_medicacao = med_a;
    RAISE EXCEPTION 'Transferência de medicação em uso aceita';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO dadosreproducao (id_reproducao,id_propriedade,id_bufala,id_bufalo) VALUES (gen_random_uuid(),a,animal_a,animal_b);
    RAISE EXCEPTION 'Cobertura de duas propriedades aceita';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO dadoslactacao VALUES (gen_random_uuid(),b,animal_b,ciclo_a);
    RAISE EXCEPTION 'Ciclo de outra propriedade aceito';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO dadoslactacao VALUES (gen_random_uuid(),a,null,ciclo_a);
    RAISE EXCEPTION 'Ciclo sem animal aceito';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO alertas (id_alerta,id_propriedade,animal_id) VALUES (gen_random_uuid(),null,animal_a);
    RAISE EXCEPTION 'Alerta sem propriedade aceito';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END
$$;
GRANT SELECT ON public.bufalo TO legado;
ALTER TABLE public.bufalo DISABLE ROW LEVEL SECURITY;
SQL

if "${psql[@]}" < "$root/drizzle/0006_papel-restrito-api.sql" >/dev/null 2>&1; then
  echo 'A migração deveria recusar privilégios herdados.' >&2
  exit 1
fi

"${psql[@]}" <<'SQL'
DO $$ BEGIN
  IF to_regrole('buffs_api') IS NOT NULL OR (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.bufalo'::regclass) THEN
    RAISE EXCEPTION 'A migração de permissões não foi revertida';
  END IF;
END $$;
REVOKE SELECT ON public.bufalo FROM legado;
GRANT SELECT ON public.bufalo TO PUBLIC, authenticated;
GRANT SELECT ON public.bufalo TO service_role;
SQL
"${psql[@]}" < "$root/drizzle/0006_papel-restrito-api.sql"

"${psql[@]}" <<'SQL'
CREATE ROLE login_api_teste LOGIN INHERIT;
GRANT buffs_api TO login_api_teste;
SET SESSION AUTHORIZATION login_api_teste;
DO $$ BEGIN
  IF NOT row_security_active('public.bufalo') OR (SELECT count(*) FROM public.bufalo) <> 2 THEN
    RAISE EXCEPTION 'A API não conseguiu operar sob RLS com seu papel próprio';
  END IF;
  BEGIN
    PERFORM * FROM public.etl_jobs;
    RAISE EXCEPTION 'A API tem acesso ao ETL legado';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    TRUNCATE public.bufalo;
    RAISE EXCEPTION 'A API recebeu TRUNCATE';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM * FROM public.fora_da_lista;
    RAISE EXCEPTION 'A API recebeu privilégios em tabela fora da lista';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    DELETE FROM public.propriedade;
    RAISE EXCEPTION 'A API recebeu DELETE em entidade de negócio';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    CREATE TABLE public.proibida (id integer);
    RAISE EXCEPTION 'A API recebeu CREATE no esquema';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
INSERT INTO usuariopropriedade VALUES (gen_random_uuid(), '00000000-0000-4000-8000-000000000001', 'FUNCIONARIO');
DELETE FROM usuariopropriedade;
UPDATE bufalo SET brinco = brinco;
INSERT INTO dadossanitarios VALUES (gen_random_uuid(),'b0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-000000000001',null);
RESET SESSION AUTHORIZATION;

SET ROLE authenticated;
DO $$ BEGIN
  BEGIN
    PERFORM * FROM public.bufalo;
    RAISE EXCEPTION 'A Data API autenticada recebeu acesso';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN
  BEGIN
    INSERT INTO public.bufalo (id_bufalo, id_propriedade) VALUES (gen_random_uuid(), gen_random_uuid());
    RAISE EXCEPTION 'O papel anon recebeu acesso de escrita';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
SET ROLE service_role;
SELECT count(*) FROM public.bufalo;
RESET ROLE;
SQL

auditoria="$("${psql[@]}" < "$root/docs/seguranca/sql/auditar-integridade-postgres.sql" 2>&1)"
if [[ "$auditoria" != *"fk_escopo_bufalo_grupo"* ]]; then
  echo 'O diagnóstico deveria indicar o vínculo legado entre búfalo e grupo.' >&2
  exit 1
fi
"${psql[@]}" < "$root/docs/seguranca/sql/auditar-permissoes-postgres.sql" >/dev/null

if "${psql[@]}" < "$root/drizzle/0007_validar-integridade-propriedade.sql" >/dev/null 2>&1; then
  echo 'A validação deveria identificar o vínculo legado.' >&2
  exit 1
fi
"${psql[@]}" <<'SQL'
UPDATE bufalo SET id_grupo = NULL WHERE id_bufalo = 'b0000000-0000-4000-8000-000000000002';
INSERT INTO bufalo (id_bufalo, id_propriedade, brinco) VALUES (gen_random_uuid(), '00000000-0000-4000-8000-000000000001', 'abc-1');
SQL

if "${psql[@]}" < "$root/drizzle/0007_validar-integridade-propriedade.sql" >/dev/null 2>&1; then
  echo 'A validação deveria identificar brincos normalizados duplicados.' >&2
  exit 1
fi
"${psql[@]}" <<'SQL'
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_constraint WHERE starts_with(conname,'fk_escopo_') AND convalidated) THEN
    RAISE EXCEPTION 'Validação parcial não foi revertida';
  END IF;
END $$;
UPDATE bufalo SET deleted_at = now() WHERE brinco = 'abc-1';
SQL
"${psql[@]}" < "$root/drizzle/0007_validar-integridade-propriedade.sql"
"${psql[@]}" <<'SQL'
DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_constraint WHERE starts_with(conname,'fk_escopo_') AND NOT convalidated) THEN
    RAISE EXCEPTION 'Restaram restrições sem validação';
  END IF;
  BEGIN
    INSERT INTO bufalo (id_bufalo, id_propriedade, brinco) VALUES (gen_random_uuid(), '00000000-0000-4000-8000-000000000001', 'abc-1');
    RAISE EXCEPTION 'Brinco duplicado aceito na mesma propriedade';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
END $$;
SQL
echo 'Regressões de integridade, RLS e privilégios aprovadas.'

# Exercita as políticas de organizações sobre o mesmo schema das fases anteriores.
"${psql[@]}" <<'SQL'
INSERT INTO usuario (id_usuario,cargo) VALUES
  ('10000000-0000-4000-8000-000000000001','PROPRIETARIO'),
  ('10000000-0000-4000-8000-000000000002','PROPRIETARIO'),
  ('10000000-0000-4000-8000-000000000003','VETERINARIO');
INSERT INTO propriedade (id_propriedade,id_dono,nome) VALUES
  ('00000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','A'),
  ('00000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','B'),
  ('00000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','A sem vínculo');
INSERT INTO usuariopropriedade VALUES
  ('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001','VETERINARIO'),
  ('10000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000002','VETERINARIO');
DELETE FROM dadossanitarios;
INSERT INTO dadosreproducao (id_reproducao,id_propriedade,id_bufala) VALUES
  (gen_random_uuid(),'00000000-0000-4000-8000-000000000001','b0000000-0000-4000-8000-000000000001'),
  (gen_random_uuid(),'00000000-0000-4000-8000-000000000002','b0000000-0000-4000-8000-000000000002'),
  (gen_random_uuid(),'00000000-0000-4000-8000-000000000003',NULL);
INSERT INTO materialgenetico SELECT gen_random_uuid(), id_propriedade, id_bufala FROM dadosreproducao;
INSERT INTO dadossanitarios (id_sanit,id_bufalo,id_medicao) VALUES
  (gen_random_uuid(),'b0000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-000000000001'),
  (gen_random_uuid(),'b0000000-0000-4000-8000-000000000002','c0000000-0000-4000-8000-000000000002');
INSERT INTO dadoszootecnicos VALUES
  (gen_random_uuid(),'b0000000-0000-4000-8000-000000000001'),
  (gen_random_uuid(),'b0000000-0000-4000-8000-000000000002'),
  (gen_random_uuid(),NULL);
SQL

if [[ "$modo" == --ensaio-migracao ]]; then
  echo 'Restaurando o banco fictício no estado da migração 0007.'
  "${psql[@]}" -c 'CREATE DATABASE isolamento_api TEMPLATE template0'
  docker exec "$container" pg_dump -U postgres -Fc -f /tmp/buffs-fase2.dump postgres
  docker exec "$container" pg_restore -U postgres --exit-on-error --single-transaction \
    -d isolamento_api /tmp/buffs-fase2.dump
  if ! docker exec -i "$container" sh -es <<'SH'
    pg_dump -U postgres postgres > /tmp/buffs-origem.sql
    pg_dump -U postgres isolamento_api > /tmp/buffs-restaurado.sql
    sed -i '/^\\restrict /d; /^\\unrestrict /d' /tmp/buffs-origem.sql /tmp/buffs-restaurado.sql
    # Ao restaurar este CHECK, o PostgreSQL distribui o cast do array para seus elementos.
    sed -i "/CONSTRAINT usuariopropriedade_cargo_valido/ s/(ARRAY\['GERENTE'::character varying, 'FUNCIONARIO'::character varying, 'VETERINARIO'::character varying\])::text\[\]/ARRAY[('GERENTE'::character varying)::text, ('FUNCIONARIO'::character varying)::text, ('VETERINARIO'::character varying)::text]/" /tmp/buffs-origem.sql
    cmp -s /tmp/buffs-origem.sql /tmp/buffs-restaurado.sql
SH
  then
    echo 'O esquema, os privilégios ou os dados da restauração diferem da origem.' >&2
    exit 1
  fi
  psql+=(-d isolamento_api)
  dados_antes="$("${psql[@]}" -Atq -f - < "$root/test/seguranca/comparar-dados-fase2.sql")"
  echo 'Restauração conferida. Aplicando as migrações da fase 2 à cópia.'
fi

"${psql[@]}" < "$root/drizzle/0008_organizacoes-e-vinculos.sql"
if [[ "$modo" == --ensaio-migracao ]]; then
  dados_depois="$("${psql[@]}" -Atq -f - < "$root/test/seguranca/comparar-dados-fase2.sql")"
  if [[ "$dados_antes" != "$dados_depois" ]]; then
    echo 'A migração 0008 alterou os campos legados ou o conjunto de registros.' >&2
    exit 1
  fi
  echo 'Dados legados preservados após a migração 0008.'
fi
"${psql[@]}" < "$root/drizzle/0009_rls-rebanho.sql"
"${psql[@]}" < "$root/drizzle/0010_rls-reproducao-saude-zootecnia.sql"

"${psql[@]}" <<'SQL'
SET SESSION AUTHORIZATION login_api_teste;
DO $$
DECLARE
  a uuid := '00000000-0000-4000-8000-000000000001';
  b uuid := '00000000-0000-4000-8000-000000000002';
  animal_a uuid := 'b0000000-0000-4000-8000-000000000001';
  animal_b uuid := 'b0000000-0000-4000-8000-000000000002';
  med_a uuid := 'c0000000-0000-4000-8000-000000000001';
  med_b uuid := 'c0000000-0000-4000-8000-000000000002';
  tabela text;
  total integer;
  vacina uuid := gen_random_uuid();
BEGIN
  FOREACH tabela IN ARRAY ARRAY['dadosreproducao','materialgenetico','dadossanitarios','medicacoes','dadoszootecnicos'] LOOP
    EXECUTE format('SELECT count(*) FROM %I', tabela) INTO total;
    IF total <> 0 THEN RAISE EXCEPTION 'Acesso a % sem escopo', tabela; END IF;
  END LOOP;

  PERFORM set_config('buffs.usuario_id', '10000000-0000-4000-8000-000000000003', true);
  PERFORM set_config('buffs.organizacao_id', (SELECT id_organizacao FROM propriedade WHERE id_propriedade = a)::text, true);
  FOREACH tabela IN ARRAY ARRAY['dadosreproducao','materialgenetico','dadossanitarios','medicacoes'] LOOP
    EXECUTE format('SELECT count(*) FROM %I WHERE id_propriedade = $1', tabela) INTO total USING a;
    IF total <> 1 THEN RAISE EXCEPTION 'Escopo legítimo indisponível em %', tabela; END IF;
    EXECUTE format('SELECT count(*) FROM %I WHERE id_propriedade <> $1', tabela) INTO total USING a;
    IF total <> 0 THEN RAISE EXCEPTION 'Escopo externo visível em %', tabela; END IF;
    BEGIN
      IF tabela = 'dadossanitarios' THEN
        UPDATE dadossanitarios SET id_bufalo = animal_b;
      ELSE
        EXECUTE format('UPDATE %I SET id_propriedade = $1', tabela) USING b;
      END IF;
      RAISE EXCEPTION 'Transferência entre organizações aceita em %', tabela;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;
  IF (SELECT count(*) FROM dadoszootecnicos) <> 1 OR NOT EXISTS (SELECT FROM dadoszootecnicos WHERE id_bufalo = animal_a) THEN
    RAISE EXCEPTION 'O escopo zootécnico deve vir do animal';
  END IF;

  INSERT INTO dadosreproducao (id_reproducao,id_propriedade,id_bufala) VALUES (gen_random_uuid(),a,animal_a);
  INSERT INTO dadossanitarios (id_sanit,id_bufalo,id_medicao) VALUES (vacina,animal_a,med_a);
  IF NOT EXISTS (SELECT FROM dadossanitarios WHERE id_sanit = vacina AND id_propriedade = a) THEN
    RAISE EXCEPTION 'Vacinação legítima precisa herdar o escopo do animal';
  END IF;
  BEGIN
    INSERT INTO dadossanitarios VALUES (gen_random_uuid(),animal_b,med_b,a);
    RAISE EXCEPTION 'O id informado não pode dar acesso a animal de outra organização';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO dadossanitarios (id_sanit,id_bufalo,id_medicao) VALUES (gen_random_uuid(),animal_a,med_b);
    RAISE EXCEPTION 'A vacinação aceitou medicação de outra propriedade';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  INSERT INTO dadoszootecnicos VALUES (gen_random_uuid(),animal_a);
  BEGIN
    INSERT INTO dadoszootecnicos VALUES (gen_random_uuid(),animal_b);
    RAISE EXCEPTION 'Pesagem de outra organização aceita';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE dadoszootecnicos SET id_bufalo = animal_b;
    RAISE EXCEPTION 'Pesagem transferida para animal de outra organização';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  PERFORM set_config('buffs.usuario_id', '', true);
  PERFORM set_config('buffs.organizacao_id', '', true);
  PERFORM set_config('buffs.job_propriedade_id', b::text, true);
  FOREACH tabela IN ARRAY ARRAY['dadosreproducao','materialgenetico','dadossanitarios','medicacoes'] LOOP
    EXECUTE format('SELECT count(*) FROM %I', tabela) INTO total;
    IF total <> 1 THEN RAISE EXCEPTION 'Job não manteve o escopo em %', tabela; END IF;
    EXECUTE format('SELECT count(*) FROM %I WHERE id_propriedade = $1', tabela) INTO total USING b;
    IF total <> 1 THEN RAISE EXCEPTION 'Job acessou escopo errado em %', tabela; END IF;
  END LOOP;
  IF (SELECT count(*) FROM dadoszootecnicos) <> 1 OR NOT EXISTS (SELECT FROM dadoszootecnicos WHERE id_bufalo = animal_b) THEN
    RAISE EXCEPTION 'Job ultrapassou o escopo zootécnico';
  END IF;
  PERFORM set_config('buffs.job_propriedade_id', a::text, true);
  IF EXISTS (SELECT FROM materialgenetico WHERE id_propriedade <> a) THEN
    RAISE EXCEPTION 'Job acessou outra propriedade da mesma organização';
  END IF;
END
$$;
DO $$ BEGIN
  IF EXISTS (SELECT FROM dadoszootecnicos) OR EXISTS (SELECT FROM dadossanitarios) THEN
    RAISE EXCEPTION 'O contexto permaneceu após encerrar a transação';
  END IF;
END $$;
RESET SESSION AUTHORIZATION;
SQL
echo 'Regressões de RLS por organização em reprodução, vacinação e zootecnia aprovadas.'

"${psql[@]}" < "$root/drizzle/0011_rls-producao-leite-alimentacao.sql"
"${psql[@]}" <<'SQL'
DO $$
DECLARE
  a uuid := '00000000-0000-4000-8000-000000000001';
  b uuid := '00000000-0000-4000-8000-000000000002';
  a_sem_vinculo uuid := '00000000-0000-4000-8000-000000000003';
  animal_a uuid := 'b0000000-0000-4000-8000-000000000001';
  animal_b uuid := 'b0000000-0000-4000-8000-000000000002';
  ciclo_a uuid := 'e0000000-0000-4000-8000-000000000001';
  ciclo_b uuid := gen_random_uuid();
BEGIN
  INSERT INTO grupo (id_grupo,id_propriedade) VALUES (gen_random_uuid(),b);
  INSERT INTO ciclolactacao VALUES (ciclo_b,b,animal_b), (gen_random_uuid(),a_sem_vinculo,NULL);
  INSERT INTO dadoslactacao VALUES (gen_random_uuid(),a,animal_a,ciclo_a),
    (gen_random_uuid(),b,animal_b,ciclo_b), (gen_random_uuid(),a_sem_vinculo,NULL,NULL);
  INSERT INTO estoqueleite (id_estoque,id_propriedade)
    SELECT gen_random_uuid(), id_propriedade FROM propriedade;
  INSERT INTO industria (id_industria,id_propriedade)
    SELECT gen_random_uuid(), id_propriedade FROM propriedade;
  INSERT INTO coleta (id_coleta,id_propriedade,id_industria)
    SELECT gen_random_uuid(), id_propriedade, id_industria FROM industria;
  INSERT INTO alimentacaodef (id_aliment_def,id_propriedade)
    SELECT gen_random_uuid(), id_propriedade FROM propriedade;
  INSERT INTO alimregistro (id_registro,id_propriedade,id_aliment_def)
    SELECT gen_random_uuid(), id_propriedade, id_aliment_def FROM alimentacaodef;
END
$$;

SET SESSION AUTHORIZATION login_api_teste;
DO $$
DECLARE
  a uuid := '00000000-0000-4000-8000-000000000001';
  b uuid := '00000000-0000-4000-8000-000000000002';
  animal_a uuid := 'b0000000-0000-4000-8000-000000000001';
  ciclo_a uuid := 'e0000000-0000-4000-8000-000000000001';
  ciclo_b uuid;
  industria_b uuid;
  definicao_a uuid;
  definicao_b uuid;
  grupo_b uuid;
  tabela text;
  chave text;
  total integer;
  visiveis uuid[];
BEGIN
  FOREACH tabela IN ARRAY ARRAY['ciclolactacao','dadoslactacao','estoqueleite','coleta','industria','alimentacaodef','alimregistro'] LOOP
    EXECUTE format('SELECT count(*) FROM %I', tabela) INTO total;
    IF total <> 0 THEN RAISE EXCEPTION 'Acesso sem contexto em %', tabela; END IF;
  END LOOP;

  PERFORM set_config('buffs.usuario_id', '10000000-0000-4000-8000-000000000003', true);
  PERFORM set_config('buffs.organizacao_id', (SELECT id_organizacao FROM propriedade WHERE id_propriedade = b)::text, true);
  SELECT id_ciclo_lactacao INTO STRICT ciclo_b FROM ciclolactacao;
  SELECT id_industria INTO STRICT industria_b FROM industria;
  SELECT id_aliment_def INTO STRICT definicao_b FROM alimentacaodef;
  SELECT id_grupo INTO STRICT grupo_b FROM grupo;

  PERFORM set_config('buffs.organizacao_id', (SELECT id_organizacao FROM propriedade WHERE id_propriedade = a)::text, true);
  SELECT id_aliment_def INTO STRICT definicao_a FROM alimentacaodef;
  FOR tabela, chave IN VALUES
    ('ciclolactacao','id_ciclo_lactacao'), ('dadoslactacao','id_lact'), ('estoqueleite','id_estoque'),
    ('coleta','id_coleta'), ('industria','id_industria'), ('alimentacaodef','id_aliment_def'), ('alimregistro','id_registro')
  LOOP
    EXECUTE format('SELECT array_agg(id_propriedade) FROM %I', tabela) INTO visiveis;
    IF visiveis IS DISTINCT FROM ARRAY[a] THEN RAISE EXCEPTION 'Escopo de leitura incorreto em %', tabela; END IF;
    BEGIN
      EXECUTE format('INSERT INTO %I (%I,id_propriedade) VALUES (gen_random_uuid(), $1)', tabela, chave) USING b;
      RAISE EXCEPTION 'Inserção em outra organização aceita em %', tabela;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
      EXECUTE format('UPDATE %I SET id_propriedade = $1', tabela) USING b;
      RAISE EXCEPTION 'Transferência para outra organização aceita em %', tabela;
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;

  INSERT INTO dadoslactacao VALUES (gen_random_uuid(),a,animal_a,ciclo_a);
  INSERT INTO alimregistro (id_registro,id_propriedade,id_aliment_def) VALUES (gen_random_uuid(),a,definicao_a);
  BEGIN
    INSERT INTO dadoslactacao VALUES (gen_random_uuid(),a,animal_a,ciclo_b);
    RAISE EXCEPTION 'Ordenha aceitou um ciclo de outra propriedade';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO coleta (id_coleta,id_propriedade,id_industria) VALUES (gen_random_uuid(),a,industria_b);
    RAISE EXCEPTION 'Retirada aceitou um laticínio de outra propriedade';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO alimregistro (id_registro,id_propriedade,id_aliment_def) VALUES (gen_random_uuid(),a,definicao_b);
    RAISE EXCEPTION 'Registro aceitou uma definição de alimentação de outra propriedade';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO alimregistro (id_registro,id_propriedade,id_grupo,id_aliment_def) VALUES (gen_random_uuid(),a,grupo_b,definicao_a);
    RAISE EXCEPTION 'Registro alimentar aceitou um grupo de outra propriedade';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;

  PERFORM set_config('buffs.usuario_id', '', true);
  PERFORM set_config('buffs.organizacao_id', '', true);
  PERFORM set_config('buffs.job_propriedade_id', a::text, true);
  IF (SELECT count(*) FROM dadoslactacao) <> 2 OR EXISTS (SELECT FROM dadoslactacao WHERE id_propriedade <> a)
    OR (SELECT count(*) FROM ciclolactacao) <> 1 OR EXISTS (SELECT FROM ciclolactacao WHERE id_propriedade <> a) THEN
    RAISE EXCEPTION 'O job deve consultar apenas as ordenhas e ciclos da propriedade';
  END IF;
END
$$;
RESET SESSION AUTHORIZATION;
SQL
echo 'Regressões de RLS por organização em produção de leite e alimentação aprovadas.'

"${psql[@]}" < "$root/drizzle/0012_rls-alertas-movimentacoes-lote.sql"
"${psql[@]}" <<'SQL'
INSERT INTO lote (id_lote,id_propriedade)
  SELECT gen_random_uuid(), id_propriedade FROM propriedade;
INSERT INTO movlote (id_movimento,id_propriedade,id_lote_atual)
  SELECT gen_random_uuid(), id_propriedade, id_lote FROM lote;
INSERT INTO alertas (id_alerta,id_propriedade,animal_id)
  SELECT gen_random_uuid(), id_propriedade, id_bufala FROM (
    SELECT DISTINCT ON (id_propriedade) id_propriedade, id_bufala
    FROM dadosreproducao ORDER BY id_propriedade
  ) cobertura;

SET SESSION AUTHORIZATION login_api_teste;
DO $$
DECLARE
  a uuid := '00000000-0000-4000-8000-000000000001';
  b uuid := '00000000-0000-4000-8000-000000000002';
  animal_b uuid := 'b0000000-0000-4000-8000-000000000002';
  lote_b uuid;
  grupo_b uuid;
BEGIN
  IF EXISTS (SELECT FROM alertas) OR EXISTS (SELECT FROM movlote) THEN
    RAISE EXCEPTION 'Alertas ou movimentações visíveis sem escopo';
  END IF;

  PERFORM set_config('buffs.usuario_id', '10000000-0000-4000-8000-000000000003', true);
  PERFORM set_config('buffs.organizacao_id', (SELECT id_organizacao FROM propriedade WHERE id_propriedade = b)::text, true);
  SELECT id_lote INTO STRICT lote_b FROM lote;
  SELECT id_grupo INTO STRICT grupo_b FROM grupo;
  PERFORM set_config('buffs.organizacao_id', (SELECT id_organizacao FROM propriedade WHERE id_propriedade = a)::text, true);
  IF (SELECT array_agg(id_propriedade) FROM alertas) IS DISTINCT FROM ARRAY[a]
    OR (SELECT array_agg(id_propriedade) FROM movlote) IS DISTINCT FROM ARRAY[a] THEN
    RAISE EXCEPTION 'Escopo incorreto para membro de duas organizações';
  END IF;
  BEGIN
    INSERT INTO alertas (id_alerta,id_propriedade) VALUES (gen_random_uuid(),b);
    RAISE EXCEPTION 'Alerta criado em outra organização';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE movlote SET id_propriedade = b;
    RAISE EXCEPTION 'Movimentação transferida a outra organização';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    INSERT INTO alertas (id_alerta,id_propriedade,animal_id) VALUES (gen_random_uuid(),a,animal_b);
    RAISE EXCEPTION 'Alerta aceitou animal de outra fazenda';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO movlote (id_movimento,id_propriedade,id_grupo) VALUES (gen_random_uuid(),a,grupo_b);
    RAISE EXCEPTION 'Movimentação aceitou grupo de outra fazenda';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    UPDATE movlote SET id_lote_anterior = lote_b;
    RAISE EXCEPTION 'Movimentação aceitou lote de origem de outra fazenda';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    UPDATE movlote SET id_lote_atual = lote_b;
    RAISE EXCEPTION 'Movimentação aceitou lote de destino de outra fazenda';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;

  PERFORM set_config('buffs.usuario_id', '', true);
  PERFORM set_config('buffs.organizacao_id', '', true);
  PERFORM set_config('buffs.job_propriedade_id', b::text, true);
  INSERT INTO alertas (id_alerta,id_propriedade,animal_id) VALUES (gen_random_uuid(),b,animal_b);
  IF (SELECT array_agg(id_propriedade) FROM alertas) IS DISTINCT FROM ARRAY[b,b] THEN
    RAISE EXCEPTION 'O job deve ler e gravar alertas apenas na propriedade agendada';
  END IF;
  BEGIN
    UPDATE alertas SET id_propriedade = a;
    RAISE EXCEPTION 'O job atualizou um alerta para outra propriedade';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$$;
RESET SESSION AUTHORIZATION;
SQL
echo 'Regressões de RLS por organização em alertas e movimentações de lote aprovadas.'

# Simula as concessões padrão de funções em public no Supabase.
"${psql[@]}" -c 'ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role'
"${psql[@]}" < "$root/drizzle/0013_rls-propriedades-enderecos-vinculos.sql"
"${psql[@]}" <<'SQL'
INSERT INTO usuario (id_usuario,cargo) VALUES ('10000000-0000-4000-8000-000000000004','PROPRIETARIO');
SET SESSION AUTHORIZATION login_api_teste;
DO $$
DECLARE
  a uuid := '00000000-0000-4000-8000-000000000001';
  b uuid := '00000000-0000-4000-8000-000000000002';
  membro uuid := '10000000-0000-4000-8000-000000000003';
  dono_a uuid := '10000000-0000-4000-8000-000000000001';
  novo_dono uuid := '10000000-0000-4000-8000-000000000004';
  endereco_novo uuid := gen_random_uuid();
  fazenda_nova uuid := gen_random_uuid();
  org_a uuid;
  org_b uuid;
  org_nova uuid;
BEGIN
  IF EXISTS (SELECT FROM propriedade) OR EXISTS (SELECT FROM endereco) OR EXISTS (SELECT FROM organizacao)
    OR EXISTS (SELECT FROM usuarioorganizacao) OR EXISTS (SELECT FROM usuariopropriedade) THEN
    RAISE EXCEPTION 'Leitura administrativa sem identidade';
  END IF;
  IF (SELECT count(*) FROM buffs_propriedades_para_jobs()) <> 3 THEN
    RAISE EXCEPTION 'Descoberta de propriedades para jobs indisponível';
  END IF;

  PERFORM set_config('buffs.usuario_id', membro::text, true);
  IF (SELECT count(*) FROM usuarioorganizacao) <> 2 OR EXISTS (SELECT FROM buffs_propriedades_para_jobs()) THEN
    RAISE EXCEPTION 'A descoberta autenticada deve devolver apenas os vínculos do usuário';
  END IF;
  SELECT id_organizacao INTO STRICT org_a FROM propriedade WHERE id_propriedade = a;
  SELECT id_organizacao INTO STRICT org_b FROM propriedade WHERE id_propriedade = b;
  PERFORM set_config('buffs.organizacao_id', org_a::text, true);
  BEGIN
    UPDATE usuarioorganizacao SET cargo = 'ADMIN' WHERE id_usuario = membro AND id_organizacao = org_a;
    RAISE EXCEPTION 'Autoatribuição de administrador aceita';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  IF (SELECT array_agg(id_propriedade) FROM propriedade) IS DISTINCT FROM ARRAY[a] THEN
    RAISE EXCEPTION 'Membro acessou fazenda de outra organização ou sem vínculo';
  END IF;

  PERFORM set_config('buffs.usuario_id', dono_a::text, true);
  DELETE FROM usuarioorganizacao WHERE id_usuario = membro AND id_organizacao = org_a;
  IF NOT FOUND THEN RAISE EXCEPTION 'Administrador não conseguiu revogar o vínculo'; END IF;
  PERFORM set_config('buffs.usuario_id', membro::text, true);
  IF EXISTS (SELECT FROM propriedade) OR EXISTS (SELECT FROM usuariopropriedade) OR EXISTS (SELECT FROM alertas) THEN
    RAISE EXCEPTION 'Acesso permaneceu após revogação na organização ativa';
  END IF;
  PERFORM set_config('buffs.organizacao_id', org_b::text, true);
  IF (SELECT array_agg(id_propriedade) FROM propriedade) IS DISTINCT FROM ARRAY[b] THEN
    RAISE EXCEPTION 'Revogação afetou a outra organização do usuário';
  END IF;

  PERFORM set_config('buffs.usuario_id', novo_dono::text, true);
  PERFORM set_config('buffs.organizacao_id', '', true);
  INSERT INTO endereco (id_endereco,id_criador,cidade) VALUES (endereco_novo,novo_dono,'Endereço inicial');
  UPDATE endereco SET cidade = 'Outro endereço' WHERE id_endereco = endereco_novo;
  IF FOUND THEN RAISE EXCEPTION 'Rascunho de endereço foi alterado antes do vínculo'; END IF;
  org_nova := buffs_criar_organizacao('Organização inicial');
  PERFORM set_config('buffs.organizacao_id', org_nova::text, true);
  INSERT INTO propriedade (id_propriedade,id_organizacao,id_dono,nome,id_endereco)
    VALUES (fazenda_nova,org_nova,novo_dono,'Primeira fazenda',endereco_novo);
  IF (SELECT array_agg(id_endereco) FROM endereco) IS DISTINCT FROM ARRAY[endereco_novo] THEN
    RAISE EXCEPTION 'Endereço inicial indisponível após o vínculo';
  END IF;
END
$$;
RESET SESSION AUTHORIZATION;

DO $$ BEGIN
  IF has_function_privilege('anon','public.buffs_criar_organizacao(varchar)','EXECUTE')
    OR has_function_privilege('authenticated','public.buffs_edita_endereco(uuid)','EXECUTE')
    OR has_function_privilege('service_role','public.buffs_propriedades_para_jobs()','EXECUTE') THEN
    RAISE EXCEPTION 'Função privilegiada acessível a outro papel de execução';
  END IF;
END $$;
SQL
echo 'Regressões de RLS por organização no cadastro e na revogação aprovadas.'

"${psql[@]}" <<'SQL'
ALTER TABLE usuario ADD COLUMN auth_id varchar UNIQUE, ADD COLUMN email varchar, ADD COLUMN nome varchar,
  ADD COLUMN telefone varchar, ADD COLUMN updated_at timestamptz, ALTER COLUMN id_usuario SET DEFAULT gen_random_uuid();
ALTER TABLE dadoslactacao ADD COLUMN id_usuario uuid, ADD COLUMN deleted_at timestamptz;
ALTER TABLE alimregistro ADD COLUMN id_usuario uuid, ADD COLUMN deleted_at timestamptz;
UPDATE usuario SET auth_id = 'auth-' || right(id_usuario::text, 1), email = right(id_usuario::text, 1) || '@local.example', nome = 'Perfil local';
UPDATE dadoslactacao SET id_usuario = '10000000-0000-4000-8000-000000000002'
WHERE id_propriedade = '00000000-0000-4000-8000-000000000002';
INSERT INTO raca VALUES (gen_random_uuid());
INSERT INTO etl_jobs VALUES (gen_random_uuid());
GRANT SELECT (id) ON public.etl_jobs TO PUBLIC, buffs_api, authenticated;
SQL
"${psql[@]}" < "$root/drizzle/0014_rls-perfis-catalogo-etl.sql"

"${psql[@]}" <<'SQL'
SET SESSION AUTHORIZATION login_api_teste;
DO $$
DECLARE
  dono_a uuid := '10000000-0000-4000-8000-000000000001';
  dono_b uuid := '10000000-0000-4000-8000-000000000002';
  membro uuid := '10000000-0000-4000-8000-000000000003';
  b uuid := '00000000-0000-4000-8000-000000000002';
  org_b uuid;
  ordenha_b uuid;
  perfis uuid[];
BEGIN
  IF EXISTS (SELECT FROM usuario) OR (SELECT count(*) FROM raca) <> 1 THEN
    RAISE EXCEPTION 'Perfis e catálogo global receberam o mesmo escopo';
  END IF;
  IF (SELECT id_usuario FROM buffs_resolver_identidade('auth-3')) IS DISTINCT FROM membro
    OR NOT buffs_existe_perfil('1@local.example', NULL) THEN
    RAISE EXCEPTION 'Autenticação ou detecção global de duplicados indisponível';
  END IF;
  BEGIN
    PERFORM id FROM etl_jobs;
    RAISE EXCEPTION 'O papel da API lê a coluna do ETL';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  PERFORM set_config('buffs.usuario_id', membro::text, true);
  SELECT id_organizacao INTO STRICT org_b FROM propriedade WHERE id_propriedade = b;
  PERFORM set_config('buffs.organizacao_id', org_b::text, true);
  IF (SELECT array_agg(id_usuario) FROM usuario) IS DISTINCT FROM ARRAY[membro] OR (SELECT count(*) FROM raca) <> 1 THEN
    RAISE EXCEPTION 'Membro acessou outro perfil ou perdeu o catálogo global';
  END IF;
  SELECT id_lact INTO STRICT ordenha_b FROM dadoslactacao WHERE id_propriedade = b;
  IF buffs_autoria_operacao('ordenha', ordenha_b) IS DISTINCT FROM jsonb_build_object('idUsuario', dono_b, 'nome', 'Perfil local') THEN
    RAISE EXCEPTION 'A autoria operacional legítima não foi preservada';
  END IF;
  BEGIN
    UPDATE usuario SET cargo = 'PROPRIETARIO' WHERE id_usuario = membro;
    RAISE EXCEPTION 'Membro alterou o próprio cargo';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    UPDATE usuario SET id_endereco = gen_random_uuid() WHERE id_usuario = membro;
    RAISE EXCEPTION 'Membro vinculou um endereço arbitrário';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  PERFORM set_config('buffs.usuario_id', dono_b::text, true);
  SELECT array_agg(id_usuario ORDER BY id_usuario) INTO perfis FROM usuario;
  IF perfis IS DISTINCT FROM ARRAY[dono_b,membro] OR dono_a = ANY(perfis) THEN
    RAISE EXCEPTION 'Administrador recebeu perfis fora da propriedade';
  END IF;
  UPDATE usuario SET nome = 'Nome indevido' WHERE id_usuario = membro;
  IF FOUND THEN RAISE EXCEPTION 'Administrador alterou o perfil pessoal de um membro'; END IF;
END
$$;
RESET SESSION AUTHORIZATION;

-- Mesmo uma concessão posterior e uma política permissiva não liberam o ETL à API.
BEGIN;
GRANT SELECT, INSERT ON etl_jobs TO buffs_api;
CREATE POLICY teste_etl_permissiva ON etl_jobs TO buffs_api USING (true) WITH CHECK (true);
SET SESSION AUTHORIZATION login_api_teste;
DO $$ BEGIN
  IF EXISTS (SELECT FROM etl_jobs) THEN RAISE EXCEPTION 'Uma política permissiva reabriu o ETL'; END IF;
  BEGIN
    INSERT INTO etl_jobs VALUES (gen_random_uuid());
    RAISE EXCEPTION 'A API gravou no ETL legado';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET SESSION AUTHORIZATION;
ROLLBACK;

SET ROLE authenticated;
DO $$ BEGIN
  BEGIN
    PERFORM * FROM buffs_resolver_identidade('auth-3');
    RAISE EXCEPTION 'A Data API consegue consultar identidades';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM * FROM raca;
    RAISE EXCEPTION 'Catálogo publicado diretamente pela Data API';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
SQL
echo 'Regressões de perfis, catálogo global e bloqueio do ETL aprovadas.'

# A tabela fora da lista serviu como controle negativo da migração 0006.
"${psql[@]}" -c 'DROP TABLE public.fora_da_lista'
"${psql[@]}" < "$root/drizzle/0015_desempenho-rebanho-sincronizacao.sql"
"${psql[@]}" <<'SQL'
ALTER TABLE dadossanitarios ADD COLUMN necessita_retorno boolean, ADD COLUMN dt_retorno timestamptz, ADD COLUMN deleted_at timestamptz;
ALTER TABLE alertas ADD COLUMN visto boolean, ADD COLUMN tipo_evento_origem varchar, ADD COLUMN nicho varchar,
  ADD COLUMN id_evento_origem uuid, ADD COLUMN deleted_at timestamptz;
SQL
"${psql[@]}" < "$root/drizzle/0016_desempenho-jobs-alertas-maturidade.sql"
"${psql[@]}" < "$root/drizzle/0017_convites-organizacao.sql"
"${psql[@]}" < "$root/drizzle/0018_administracao-convites-organizacao.sql"
"${psql[@]}" < "$root/drizzle/0019_vinculos-ativos-membros.sql"
"${psql[@]}" < "$root/drizzle/0020_auditoria-organizacao.sql"
"${psql[@]}" <<'SQL'
INSERT INTO auditoriaorganizacao (id_evento, id_organizacao, tipo, id_usuario, id_propriedade, propriedades, ocorrido_em)
VALUES ('21000000-0000-0000-0000-000000000001', '21000000-0000-0000-0000-000000000002',
  'CONVITE_EMITIDO', '21000000-0000-0000-0000-000000000003', '21000000-0000-0000-0000-000000000004',
  '[{"idPropriedade":"21000000-0000-0000-0000-000000000004"},{"idPropriedade":"21000000-0000-0000-0000-000000000005"},{"idPropriedade":"inválido"}]',
  '2025-01-01 12:00:00.123456+00');
SQL
"${psql[@]}" < "$root/drizzle/0021_desempenho-auditoria-organizacao.sql"
"${psql[@]}" <<'SQL'
DO $$ BEGIN
  IF (SELECT array_agg(id_propriedade ORDER BY id_propriedade)
      FROM auditoriapropriedade
      WHERE id_evento = '21000000-0000-0000-0000-000000000001'
        AND id_organizacao = '21000000-0000-0000-0000-000000000002'
        AND ocorrido_em = '2025-01-01 12:00:00.123456+00') IS DISTINCT FROM
      ARRAY['21000000-0000-0000-0000-000000000004', '21000000-0000-0000-0000-000000000005']::uuid[] THEN
    RAISE EXCEPTION 'O preenchimento do histórico perdeu ou duplicou propriedades.';
  END IF;
END $$;
SQL
"${psql[@]}" < "$root/drizzle/0022_paginacao-convites-emitidos.sql"
"${psql[@]}" < "$root/drizzle/0023_paginacao-membros-organizacao.sql"
"${psql[@]}" < "$root/drizzle/0024_gestao-cargos-organizacao.sql"
"${psql[@]}" < "$root/drizzle/0025_saida-voluntaria-organizacao.sql"
"${psql[@]}" < "$root/drizzle/0026_transferencia-titularidade.sql"
"${psql[@]}" < "$root/drizzle/0027_restauracao-propriedade.sql"
"${psql[@]}" < "$root/drizzle/0028_leitura-alertas-por-conta.sql"
"${psql[@]}" < "$root/drizzle/0029_alertas-queda-producao.sql"
auditoria_fase2=("${psql[@]}" -v login_api=login_api_teste -f -)
"${auditoria_fase2[@]}" < "$root/test/seguranca/auditar-rls-fase2.sql"

"${psql[@]}" -c 'GRANT SELECT (id_raca) ON public.raca TO legado'
if diagnostico="$("${auditoria_fase2[@]}" < "$root/test/seguranca/auditar-rls-fase2.sql" 2>&1)" ||
   [[ "$diagnostico" != *"Privilégio inesperado de authenticated em public.raca."* ]]; then
  echo 'A auditoria deveria detectar uma permissão de coluna herdada.' >&2
  exit 1
fi
"${psql[@]}" -c 'REVOKE SELECT (id_raca) ON public.raca FROM legado'
"${psql[@]}" -c 'DROP POLICY buffs_api_escopo_propriedade ON public.movlote'
if diagnostico="$("${auditoria_fase2[@]}" < "$root/test/seguranca/auditar-rls-fase2.sql" 2>&1)" ||
   [[ "$diagnostico" != *"Políticas fora da configuração esperada em public.movlote."* ]]; then
  echo 'A auditoria deveria identificar a falta de uma política restritiva.' >&2
  exit 1
fi
"${psql[@]}" <<'SQL'
CREATE POLICY buffs_api_escopo_propriedade ON public.movlote AS RESTRICTIVE TO buffs_api
USING (public.buffs_acesso_propriedade(id_propriedade))
WITH CHECK (public.buffs_acesso_propriedade(id_propriedade));
SQL
"${auditoria_fase2[@]}" < "$root/test/seguranca/auditar-rls-fase2.sql" >/dev/null
echo 'Auditoria final de RLS e permissões aprovada, incluindo os controles negativos.'

# Exercita a correção legada em outro banco antes das restrições.
"${psql[@]}" -c 'CREATE DATABASE saneamento'
saneamento=("${psql[@]}" -d saneamento)
"${saneamento[@]}" <<'SQL'
CREATE TABLE grupo (id_grupo uuid PRIMARY KEY, id_propriedade uuid);
CREATE TABLE bufalo (
  id_bufalo uuid PRIMARY KEY, id_propriedade uuid, id_grupo uuid, brinco varchar(10),
  brinco_original varchar(10), deleted_at timestamptz, updated_at timestamptz, created_at timestamptz
);
CREATE TABLE industria (id_industria uuid PRIMARY KEY, id_propriedade uuid);
CREATE TABLE coleta (id_coleta uuid PRIMARY KEY, id_propriedade uuid, id_industria uuid, updated_at timestamptz);
CREATE TABLE medicacoes (id_medicacao uuid PRIMARY KEY, id_propriedade uuid);
CREATE TABLE dadossanitarios (id_sanit uuid PRIMARY KEY, id_bufalo uuid REFERENCES bufalo, id_medicao uuid, updated_at timestamptz);
CREATE TABLE materialgenetico (id_material uuid PRIMARY KEY, id_propriedade uuid);
CREATE TABLE dadosreproducao (id_reproducao uuid PRIMARY KEY, id_propriedade uuid, id_bufala uuid REFERENCES bufalo,
  id_bufalo uuid, id_semen uuid, id_ovulo uuid, updated_at timestamptz);
CREATE TABLE ciclolactacao (id_ciclo_lactacao uuid PRIMARY KEY, id_bufala uuid REFERENCES bufalo, id_propriedade uuid, updated_at timestamptz);
INSERT INTO grupo VALUES ('a0000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002');
INSERT INTO bufalo (id_bufalo,id_propriedade,id_grupo,brinco,created_at) VALUES
  ('b0000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000001',' BR-001 ','2020-01-01'),
  ('b0000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000001',null,'br-001','2021-01-01'),
  ('b0000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000001',null,'LEG0000001','2020-01-01'),
  ('b0000000-0000-4000-8000-000000000004',null,null,'ORFAO','2020-01-01');
INSERT INTO dadosreproducao (id_reproducao,id_bufala) VALUES (gen_random_uuid(),'b0000000-0000-4000-8000-000000000001');
INSERT INTO ciclolactacao (id_ciclo_lactacao) VALUES (gen_random_uuid());
INSERT INTO industria VALUES ('c0000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002');
INSERT INTO coleta (id_coleta,id_propriedade,id_industria) VALUES (gen_random_uuid(),'00000000-0000-4000-8000-000000000001','c0000000-0000-4000-8000-000000000001');
INSERT INTO medicacoes VALUES ('d0000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002');
INSERT INTO dadossanitarios (id_sanit,id_bufalo,id_medicao) VALUES (gen_random_uuid(),'b0000000-0000-4000-8000-000000000001','d0000000-0000-4000-8000-000000000001');
SQL
"${saneamento[@]}" -1 < "$root/drizzle/operacoes/sanear-legado-fase1.sql"
"${saneamento[@]}" <<'SQL'
DO $$
BEGIN
  IF (SELECT count(*) FROM buffs_migracao.fase1_antes) <> 7 THEN RAISE EXCEPTION 'Arquivo não contém todas as correções'; END IF;
  IF EXISTS (SELECT FROM bufalo WHERE id_propriedade IS NULL)
    OR EXISTS (SELECT FROM ciclolactacao WHERE id_propriedade IS NULL)
    OR EXISTS (SELECT FROM dadosreproducao WHERE id_propriedade IS NULL) THEN
    RAISE EXCEPTION 'Persistiram dados sem propriedade';
  END IF;
  IF (SELECT count(*) FROM bufalo) <> 3 OR NOT EXISTS (
    SELECT FROM bufalo WHERE brinco='LEG0000002' AND brinco_original='br-001'
  ) OR NOT EXISTS (SELECT FROM bufalo WHERE brinco=' BR-001 ') THEN
    RAISE EXCEPTION 'A correção do brinco não preservou os animais ou reutilizou código';
  END IF;
  IF EXISTS (SELECT FROM bufalo WHERE id_grupo IS NOT NULL)
    OR EXISTS (SELECT FROM coleta WHERE id_industria IS NOT NULL)
    OR EXISTS (SELECT FROM dadossanitarios WHERE id_medicao IS NOT NULL) THEN
    RAISE EXCEPTION 'Vínculo cruzado não removido';
  END IF;
  IF has_schema_privilege('authenticated','buffs_migracao','USAGE')
    OR has_table_privilege('buffs_api','buffs_migracao.fase1_antes','SELECT') THEN
    RAISE EXCEPTION 'Arquivo acessível à aplicação ou à Data API';
  END IF;
END
$$;
INSERT INTO bufalo (id_bufalo,brinco) VALUES ('b0000000-0000-4000-8000-000000000005','REFERENCIA');
INSERT INTO dadossanitarios (id_sanit,id_bufalo) VALUES (gen_random_uuid(),'b0000000-0000-4000-8000-000000000005');
SQL

if "${saneamento[@]}" -1 < "$root/drizzle/operacoes/sanear-legado-fase1.sql" >/dev/null 2>&1; then
  echo 'Um registro ainda referenciado não deveria ser arquivado.' >&2
  exit 1
fi
"${saneamento[@]}" <<'SQL'
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM bufalo WHERE brinco='REFERENCIA') OR (SELECT count(*) FROM buffs_migracao.fase1_antes) <> 7
  THEN RAISE EXCEPTION 'A tentativa malsucedida alterou o histórico'; END IF;
END $$;
SQL
echo 'Regressões de saneamento e preservação dos registros aprovadas.'

if [[ -n "$modo" ]]; then
  endereco_postgres="$(docker port "$container" 5432/tcp)"
  if [[ ! "$endereco_postgres" =~ ^127\.0\.0\.1:[0-9]+$ ]]; then
    echo 'O PostgreSQL descartável precisa estar disponível em uma porta local.' >&2
    exit 1
  fi
  if [[ "$modo" == --com-api ]]; then
    "${psql[@]}" -c 'CREATE DATABASE isolamento_api'
  fi
  echo 'Executando os testes de isolamento com o login restrito da API.'
  cd "$root"
  BUFFS_TEST_DATABASE_URL="postgresql://postgres:${senha_postgres}@${endereco_postgres}/isolamento_api" \
    npm test -- --runInBand --runTestsByPath \
    src/modules/usuario/repositories/cargos-por-propriedade.postgres.spec.ts \
    src/modules/alerta/repositories/alerta.repository.postgres.spec.ts
  echo 'Validação local de multitenancy aprovada.'
fi
