BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.alertas ENABLE ROW LEVEL SECURITY;
CREATE POLICY buffs_api_escopo_propriedade ON public.alertas AS RESTRICTIVE TO buffs_api
USING (public.buffs_acesso_propriedade(id_propriedade))
WITH CHECK (public.buffs_acesso_propriedade(id_propriedade));

ALTER TABLE public.movlote ENABLE ROW LEVEL SECURITY;
CREATE POLICY buffs_api_escopo_propriedade ON public.movlote AS RESTRICTIVE TO buffs_api
USING (public.buffs_acesso_propriedade(id_propriedade))
WITH CHECK (public.buffs_acesso_propriedade(id_propriedade));

COMMIT;
