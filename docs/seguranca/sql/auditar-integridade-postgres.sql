-- Executar depois da 0005. O resultado mostra contagens, sem expor registros.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;

DO $$
DECLARE
  regra record;
  condicao text;
  preenchidos text;
  total bigint;
BEGIN
  FOR regra IN
    SELECT con.* FROM pg_constraint AS con
    JOIN pg_class AS rel ON rel.oid = con.conrelid
    JOIN pg_namespace AS nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public' AND NOT con.convalidated
      AND (starts_with(con.conname, 'ck_escopo_') OR starts_with(con.conname, 'fk_escopo_'))
    ORDER BY con.conrelid::regclass::text, con.conname
  LOOP
    IF regra.contype = 'c' THEN
      EXECUTE format('SELECT count(*) FROM %s WHERE NOT (%s)',
        regra.conrelid::regclass, pg_get_expr(regra.conbin, regra.conrelid)) INTO total;
    ELSE
      -- Todas as chaves desta migração usam MATCH SIMPLE.
      SELECT string_agg(format('filho.%I = pai.%I', filho.attname, pai.attname), ' AND '),
        string_agg(format('filho.%I IS NOT NULL', filho.attname), ' AND ')
      INTO condicao, preenchidos
      FROM unnest(regra.conkey, regra.confkey) AS chaves(filho, pai)
      JOIN pg_attribute AS filho ON filho.attrelid = regra.conrelid AND filho.attnum = chaves.filho
      JOIN pg_attribute AS pai ON pai.attrelid = regra.confrelid AND pai.attnum = chaves.pai;

      EXECUTE format('SELECT count(*) FROM %s AS filho WHERE %s AND NOT EXISTS (SELECT FROM %s AS pai WHERE %s)',
        regra.conrelid::regclass, preenchidos, regra.confrelid::regclass, condicao) INTO total;
    END IF;

    IF total > 0 THEN
      RAISE NOTICE '% / % — % linhas incompatíveis', regra.conrelid::regclass, regra.conname, total;
    END IF;
  END LOOP;
END
$$;

SELECT count(*) AS grupos_de_brincos_duplicados
FROM (
  SELECT id_propriedade, lower(btrim(brinco))
  FROM public.bufalo
  WHERE deleted_at IS NULL AND btrim(brinco) <> ''
  GROUP BY id_propriedade, lower(btrim(brinco))
  HAVING count(*) > 1
) AS duplicados;

COMMIT;
