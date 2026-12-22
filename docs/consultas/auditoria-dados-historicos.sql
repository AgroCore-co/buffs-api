-- Consultas somente de leitura para identificar inconsistências históricas.
-- Execute sob uma conta autorizada; os totais abrangem todas as propriedades acessíveis à conexão.
-- Não corrige dados nem atribui automaticamente registros a propriedades.

-- Ciclos ativos de animais inexistentes, removidos, machos ou de outra propriedade.
SELECT c.id_ciclo_lactacao, c.id_bufala, c.id_propriedade AS propriedade_ciclo,
       b.id_propriedade AS propriedade_animal, b.sexo, b.deleted_at AS animal_removido_em
FROM ciclolactacao c
LEFT JOIN bufalo b ON b.id_bufalo = c.id_bufala
WHERE c.deleted_at IS NULL
  AND (b.id_bufalo IS NULL OR b.deleted_at IS NOT NULL OR b.sexo IS DISTINCT FROM 'F'
       OR c.id_propriedade IS NULL OR b.id_propriedade IS DISTINCT FROM c.id_propriedade);

-- Ordenhas ativas com ciclo/animal/propriedade inconsistentes.
SELECT o.id_lact, o.id_bufala, o.id_propriedade, o.id_ciclo_lactacao,
       c.id_bufala AS bufala_ciclo, c.id_propriedade AS propriedade_ciclo
FROM dadoslactacao o
LEFT JOIN ciclolactacao c ON c.id_ciclo_lactacao = o.id_ciclo_lactacao
WHERE o.deleted_at IS NULL
  AND (c.id_ciclo_lactacao IS NULL OR c.deleted_at IS NOT NULL
       OR o.id_bufala IS DISTINCT FROM c.id_bufala OR o.id_propriedade IS DISTINCT FROM c.id_propriedade);

-- Ciclos em lactação duplicados para uma mesma búfala.
SELECT id_propriedade, id_bufala, COUNT(*) AS ciclos_ativos
FROM ciclolactacao
WHERE deleted_at IS NULL AND status = 'Em Lactação'
GROUP BY id_propriedade, id_bufala
HAVING COUNT(*) > 1;
