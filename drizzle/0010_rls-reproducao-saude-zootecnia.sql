BEGIN;
SET LOCAL lock_timeout = '5s';

-- Políticas existentes preservam a referência à função ao renomeá-la.
ALTER FUNCTION public.buffs_acesso_rebanho(uuid) RENAME TO buffs_acesso_propriedade;

DO $$
DECLARE
  tabela text;
BEGIN
  FOREACH tabela IN ARRAY ARRAY['dadosreproducao', 'materialgenetico', 'dadossanitarios', 'medicacoes'] LOOP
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

-- O registro zootécnico pertence à propriedade do animal. A consulta roda
-- como buffs_api e, portanto, também está sujeita ao RLS de búfalos da 0009.
ALTER TABLE public.dadoszootecnicos ENABLE ROW LEVEL SECURITY;
CREATE POLICY buffs_api_escopo_propriedade ON public.dadoszootecnicos AS RESTRICTIVE TO buffs_api
USING (EXISTS (SELECT 1 FROM public.bufalo animal WHERE animal.id_bufalo = dadoszootecnicos.id_bufalo))
WITH CHECK (EXISTS (SELECT 1 FROM public.bufalo animal WHERE animal.id_bufalo = dadoszootecnicos.id_bufalo));

COMMIT;
