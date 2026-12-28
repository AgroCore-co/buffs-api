-- Aplica as regras às novas gravações. A validação dos dados antigos fica na 0007.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- O escopo do evento sanitário vem do animal, inclusive em gravações feitas fora da API.
ALTER TABLE public.dadossanitarios ADD COLUMN id_propriedade uuid;
UPDATE public.dadossanitarios AS evento
SET id_propriedade = animal.id_propriedade
FROM public.bufalo AS animal
WHERE evento.id_bufalo = animal.id_bufalo AND animal.id_propriedade IS NOT NULL;

CREATE FUNCTION public.buffs_derivar_propriedade_sanitaria() RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  SELECT animal.id_propriedade INTO NEW.id_propriedade
    FROM public.bufalo AS animal WHERE animal.id_bufalo = NEW.id_bufalo;
  RETURN NEW;
END
$$;
REVOKE EXECUTE ON FUNCTION public.buffs_derivar_propriedade_sanitaria() FROM PUBLIC;

CREATE TRIGGER buffs_derivar_propriedade_sanitaria
BEFORE INSERT OR UPDATE OF id_bufalo, id_propriedade ON public.dadossanitarios
FOR EACH ROW EXECUTE FUNCTION public.buffs_derivar_propriedade_sanitaria();

ALTER TABLE public.bufalo ADD CONSTRAINT uq_escopo_bufalo UNIQUE (id_bufalo, id_propriedade);
ALTER TABLE public.grupo ADD CONSTRAINT uq_escopo_grupo UNIQUE (id_grupo, id_propriedade);
ALTER TABLE public.lote ADD CONSTRAINT uq_escopo_lote UNIQUE (id_lote, id_propriedade);
ALTER TABLE public.industria ADD CONSTRAINT uq_escopo_industria UNIQUE (id_industria, id_propriedade);
ALTER TABLE public.medicacoes ADD CONSTRAINT uq_escopo_medicacoes UNIQUE (id_medicacao, id_propriedade);
ALTER TABLE public.materialgenetico ADD CONSTRAINT uq_escopo_materialgenetico UNIQUE (id_material, id_propriedade);
ALTER TABLE public.alimentacaodef ADD CONSTRAINT uq_escopo_alimentacaodef UNIQUE (id_aliment_def, id_propriedade);
ALTER TABLE public.ciclolactacao ADD CONSTRAINT uq_escopo_ciclolactacao UNIQUE (id_ciclo_lactacao, id_propriedade, id_bufala);

ALTER TABLE public.alertas ADD CONSTRAINT ck_escopo_alertas_propriedade CHECK (id_propriedade IS NOT NULL) NOT VALID;
ALTER TABLE public.alimentacaodef ADD CONSTRAINT ck_escopo_alimentacaodef_propriedade CHECK (id_propriedade IS NOT NULL) NOT VALID;
ALTER TABLE public.alimregistro ADD CONSTRAINT ck_escopo_alimregistro_propriedade CHECK (id_propriedade IS NOT NULL) NOT VALID;
ALTER TABLE public.bufalo ADD CONSTRAINT ck_escopo_bufalo_propriedade CHECK (id_propriedade IS NOT NULL) NOT VALID;
ALTER TABLE public.ciclolactacao ADD CONSTRAINT ck_escopo_ciclolactacao_propriedade CHECK (id_propriedade IS NOT NULL) NOT VALID;
ALTER TABLE public.coleta ADD CONSTRAINT ck_escopo_coleta_propriedade CHECK (id_propriedade IS NOT NULL) NOT VALID;
ALTER TABLE public.dadoslactacao ADD CONSTRAINT ck_escopo_dadoslactacao_propriedade CHECK (id_propriedade IS NOT NULL) NOT VALID;
ALTER TABLE public.dadosreproducao ADD CONSTRAINT ck_escopo_dadosreproducao_propriedade CHECK (id_propriedade IS NOT NULL) NOT VALID;
ALTER TABLE public.dadossanitarios ADD CONSTRAINT ck_escopo_dadossanitarios_propriedade CHECK (id_propriedade IS NOT NULL) NOT VALID;
ALTER TABLE public.estoqueleite ADD CONSTRAINT ck_escopo_estoqueleite_propriedade CHECK (id_propriedade IS NOT NULL) NOT VALID;
ALTER TABLE public.grupo ADD CONSTRAINT ck_escopo_grupo_propriedade CHECK (id_propriedade IS NOT NULL) NOT VALID;
ALTER TABLE public.industria ADD CONSTRAINT ck_escopo_industria_propriedade CHECK (id_propriedade IS NOT NULL) NOT VALID;
ALTER TABLE public.lote ADD CONSTRAINT ck_escopo_lote_propriedade CHECK (id_propriedade IS NOT NULL) NOT VALID;
ALTER TABLE public.materialgenetico ADD CONSTRAINT ck_escopo_materialgenetico_propriedade CHECK (id_propriedade IS NOT NULL) NOT VALID;
ALTER TABLE public.medicacoes ADD CONSTRAINT ck_escopo_medicacoes_propriedade CHECK (id_propriedade IS NOT NULL) NOT VALID;
ALTER TABLE public.movlote ADD CONSTRAINT ck_escopo_movlote_propriedade CHECK (id_propriedade IS NOT NULL) NOT VALID;
ALTER TABLE public.dadossanitarios ADD CONSTRAINT ck_escopo_dadossanitarios_animal CHECK (id_bufalo IS NOT NULL) NOT VALID;
ALTER TABLE public.dadoslactacao ADD CONSTRAINT ck_escopo_dadoslactacao_ciclo_com_animal CHECK (id_ciclo_lactacao IS NULL OR id_bufala IS NOT NULL) NOT VALID;

ALTER TABLE public.alertas ADD CONSTRAINT fk_escopo_alertas_animal
  FOREIGN KEY (animal_id, id_propriedade) REFERENCES public.bufalo (id_bufalo, id_propriedade) NOT VALID;
ALTER TABLE public.alimregistro ADD CONSTRAINT fk_escopo_alimregistro_grupo
  FOREIGN KEY (id_grupo, id_propriedade) REFERENCES public.grupo (id_grupo, id_propriedade) NOT VALID;
ALTER TABLE public.alimregistro ADD CONSTRAINT fk_escopo_alimregistro_definicao
  FOREIGN KEY (id_aliment_def, id_propriedade) REFERENCES public.alimentacaodef (id_aliment_def, id_propriedade) NOT VALID;
ALTER TABLE public.bufalo ADD CONSTRAINT fk_escopo_bufalo_grupo
  FOREIGN KEY (id_grupo, id_propriedade) REFERENCES public.grupo (id_grupo, id_propriedade) NOT VALID;
ALTER TABLE public.bufalo ADD CONSTRAINT fk_escopo_bufalo_pai
  FOREIGN KEY (id_pai, id_propriedade) REFERENCES public.bufalo (id_bufalo, id_propriedade) NOT VALID;
ALTER TABLE public.bufalo ADD CONSTRAINT fk_escopo_bufalo_mae
  FOREIGN KEY (id_mae, id_propriedade) REFERENCES public.bufalo (id_bufalo, id_propriedade) NOT VALID;
ALTER TABLE public.bufalo ADD CONSTRAINT fk_escopo_bufalo_semen
  FOREIGN KEY (id_pai_semen, id_propriedade) REFERENCES public.materialgenetico (id_material, id_propriedade) NOT VALID;
ALTER TABLE public.bufalo ADD CONSTRAINT fk_escopo_bufalo_ovulo
  FOREIGN KEY (id_mae_ovulo, id_propriedade) REFERENCES public.materialgenetico (id_material, id_propriedade) NOT VALID;
ALTER TABLE public.ciclolactacao ADD CONSTRAINT fk_escopo_ciclolactacao_bufala
  FOREIGN KEY (id_bufala, id_propriedade) REFERENCES public.bufalo (id_bufalo, id_propriedade) NOT VALID;
ALTER TABLE public.coleta ADD CONSTRAINT fk_escopo_coleta_industria
  FOREIGN KEY (id_industria, id_propriedade) REFERENCES public.industria (id_industria, id_propriedade) NOT VALID;
ALTER TABLE public.dadoslactacao ADD CONSTRAINT fk_escopo_dadoslactacao_bufala
  FOREIGN KEY (id_bufala, id_propriedade) REFERENCES public.bufalo (id_bufalo, id_propriedade) NOT VALID;
ALTER TABLE public.dadosreproducao ADD CONSTRAINT fk_escopo_dadosreproducao_receptora
  FOREIGN KEY (id_bufala, id_propriedade) REFERENCES public.bufalo (id_bufalo, id_propriedade) NOT VALID;
ALTER TABLE public.dadosreproducao ADD CONSTRAINT fk_escopo_dadosreproducao_macho
  FOREIGN KEY (id_bufalo, id_propriedade) REFERENCES public.bufalo (id_bufalo, id_propriedade) NOT VALID;
ALTER TABLE public.dadosreproducao ADD CONSTRAINT fk_escopo_dadosreproducao_semen
  FOREIGN KEY (id_semen, id_propriedade) REFERENCES public.materialgenetico (id_material, id_propriedade) NOT VALID;
ALTER TABLE public.dadosreproducao ADD CONSTRAINT fk_escopo_dadosreproducao_ovulo
  FOREIGN KEY (id_ovulo, id_propriedade) REFERENCES public.materialgenetico (id_material, id_propriedade) NOT VALID;
ALTER TABLE public.dadossanitarios ADD CONSTRAINT fk_escopo_dadossanitarios_animal
  FOREIGN KEY (id_bufalo, id_propriedade) REFERENCES public.bufalo (id_bufalo, id_propriedade) NOT VALID;
ALTER TABLE public.dadossanitarios ADD CONSTRAINT fk_escopo_dadossanitarios_medicacao
  FOREIGN KEY (id_medicao, id_propriedade) REFERENCES public.medicacoes (id_medicacao, id_propriedade) NOT VALID;
ALTER TABLE public.lote ADD CONSTRAINT fk_escopo_lote_grupo
  FOREIGN KEY (id_grupo, id_propriedade) REFERENCES public.grupo (id_grupo, id_propriedade) NOT VALID;
ALTER TABLE public.materialgenetico ADD CONSTRAINT fk_escopo_materialgenetico_origem
  FOREIGN KEY (id_bufalo_origem, id_propriedade) REFERENCES public.bufalo (id_bufalo, id_propriedade) NOT VALID;
ALTER TABLE public.movlote ADD CONSTRAINT fk_escopo_movlote_grupo
  FOREIGN KEY (id_grupo, id_propriedade) REFERENCES public.grupo (id_grupo, id_propriedade) NOT VALID;
ALTER TABLE public.movlote ADD CONSTRAINT fk_escopo_movlote_lote_atual
  FOREIGN KEY (id_lote_atual, id_propriedade) REFERENCES public.lote (id_lote, id_propriedade) NOT VALID;
ALTER TABLE public.movlote ADD CONSTRAINT fk_escopo_movlote_lote_anterior
  FOREIGN KEY (id_lote_anterior, id_propriedade) REFERENCES public.lote (id_lote, id_propriedade) NOT VALID;
ALTER TABLE public.dadoslactacao ADD CONSTRAINT fk_escopo_dadoslactacao_ciclo
  FOREIGN KEY (id_ciclo_lactacao, id_propriedade, id_bufala)
  REFERENCES public.ciclolactacao (id_ciclo_lactacao, id_propriedade, id_bufala) NOT VALID;

COMMIT;
