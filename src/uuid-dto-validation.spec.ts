import 'reflect-metadata';
import { getMetadataStorage, validateSync } from 'class-validator';

const dtoModules = [
  './modules/saude-zootecnia/vacinacao/dto/create-vacinacao.dto',
  './modules/saude-zootecnia/dados-sanitarios/dto/create-dados-sanitarios.dto',
  './modules/saude-zootecnia/dados-zootecnicos/dto/create-dado-zootecnico.dto',
  './modules/saude-zootecnia/medicamentos/dto/create-medicacao.dto',
  './modules/gestao-propriedade/propriedade/dto/create-propriedade.dto',
  './modules/gestao-propriedade/lote/dto/create-lote.dto',
  './modules/usuario/dto/create-funcionario.dto',
  './modules/usuario/dto/base-usuario.dto',
  './modules/data-ingestion/dto/export-query.dto',
  './modules/data-ingestion/dto/export-filters.dto',
  './modules/reproducao/cobertura/dto/create-cobertura.dto',
  './modules/reproducao/simulacao/dto/encontrar-machos-compativeis.dto',
  './modules/reproducao/simulacao/dto/simular-acasalamento.dto',
  './modules/auth/dto/signup-funcionario.dto',
  './modules/auth/dto/signup-proprietario.dto',
  './modules/rebanho/bufalo/dto/update-grupo-bufalo.dto',
  './modules/rebanho/bufalo/dto/create-bufalo.dto',
  './modules/rebanho/grupo/dto/create-grupo.dto',
  './modules/rebanho/mov-lote/dto/create-mov-lote.dto',
  './modules/producao/producao-diaria/dto/create-producao-diaria.dto',
  './modules/producao/ordenha/dto/create-ordenha.dto',
  './modules/producao/predicao-producao/dto/predicao-producao.dto',
  './modules/producao/lactacao/dto/create-lactacao.dto',
  './modules/producao/retirada/dto/create-retirada.dto',
  './modules/producao/laticinios/dto/create-laticinios.dto'
];
const v4 = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
const v5 = '00e5e8a5-4aaf-5d32-a50f-ba69be274552';

describe('Compatibilidade UUID dos DTOs', () => {
  const fields: Array<{ target: new () => any; property: string; each: boolean }> = [];
  for (const path of dtoModules) {
    for (const exported of Object.values(require(path))) {
      if (typeof exported !== 'function') continue;
      const target = exported as new () => any;
      const metadata = getMetadataStorage().getTargetValidationMetadatas(target, '', false, false);
      for (const rule of metadata.filter((item) => item.name === 'isUuid')) {
        fields.push({ target, property: rule.propertyName, each: Boolean(rule.each) });
      }
    }
  }
  it('verifica os campos UUID dos DTOs afetados', () => expect(fields.length).toBeGreaterThanOrEqual(47));
  it.each([['v4', v4, false], ['v5', v5, false], ['texto inválido', 'abc', true], ['UUID incompleto', v5.slice(0, -1), true]])(
    '%s em cada campo', (_label, value, invalid) => {
      const failures: string[] = [];
      for (const field of fields) {
        const instance = new field.target();
        instance[field.property] = field.each ? [value] : value;
        const errors = validateSync(instance, { skipMissingProperties: true });
        const uuidError = errors.find((error) => error.property === field.property)?.constraints?.isUuid;
        if (Boolean(uuidError) !== invalid) failures.push(`${field.target.name}.${field.property}`);
      }
      expect(failures).toEqual([]);
    },
  );
});
