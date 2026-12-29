BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
  tabela text;
BEGIN
  FOREACH tabela IN ARRAY ARRAY[
    'ciclolactacao', 'dadoslactacao', 'estoqueleite', 'coleta', 'industria',
    'alimentacaodef', 'alimregistro'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tabela);
    EXECUTE format(
      'CREATE POLICY buffs_api_escopo_propriedade ON public.%I AS RESTRICTIVE TO buffs_api
       USING (public.buffs_acesso_propriedade(id_propriedade))
       WITH CHECK (public.buffs_acesso_propriedade(id_propriedade))',
      tabela
    );
  END LOOP;
END
$$;

COMMIT;
