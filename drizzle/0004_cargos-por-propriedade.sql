BEGIN;

ALTER TABLE usuariopropriedade ADD COLUMN IF NOT EXISTS cargo varchar(50);

UPDATE usuariopropriedade AS vinculo
SET cargo = CASE
  WHEN perfil.cargo IN ('GERENTE', 'VETERINARIO') THEN perfil.cargo
  ELSE 'FUNCIONARIO'
END
FROM usuario AS perfil
WHERE perfil.id_usuario = vinculo.id_usuario AND vinculo.cargo IS NULL;

ALTER TABLE usuariopropriedade ALTER COLUMN cargo SET NOT NULL;
ALTER TABLE usuariopropriedade DROP CONSTRAINT IF EXISTS usuariopropriedade_cargo_valido;
ALTER TABLE usuariopropriedade ADD CONSTRAINT usuariopropriedade_cargo_valido
  CHECK (cargo IN ('GERENTE', 'FUNCIONARIO', 'VETERINARIO'));

COMMIT;
