import { ForbiddenException } from '@nestjs/common';
import { DadosSanitariosController } from './dados-sanitarios.controller';

describe('DadosSanitariosController - operação global', () => {
  it('impede migração global por usuário autenticado', () => {
    const service = { migrarNormalizacaoDoencas: jest.fn() };
    const controller = new DadosSanitariosController(service as any, {} as any);
    expect(() => controller.migrarDoencas()).toThrow(ForbiddenException);
    expect(service.migrarNormalizacaoDoencas).not.toHaveBeenCalled();
  });
});
