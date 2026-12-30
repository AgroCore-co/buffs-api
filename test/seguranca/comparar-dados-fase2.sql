-- Compara o conteúdo das colunas legadas antes e depois da migração 0008.
SELECT format(
  'SELECT jsonb_build_array(%L, jsonb_agg(linha ORDER BY linha))
   FROM (SELECT to_jsonb(t) - %L::text[] AS linha FROM public.%I t) registros;',
  c.relname,
  CASE c.relname
    WHEN 'endereco' THEN ARRAY['id_criador']
    WHEN 'propriedade' THEN ARRAY['id_organizacao']
    WHEN 'usuariopropriedade' THEN ARRAY['id_organizacao']
    ELSE ARRAY[]::text[]
  END,
  c.relname
)
FROM pg_class c
WHERE c.relnamespace = 'public'::regnamespace AND c.relkind = 'r'
  AND c.relname NOT IN ('organizacao', 'usuarioorganizacao')
ORDER BY c.relname
\gexec
