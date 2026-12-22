import { NotFoundException } from '@nestjs/common';
import { AlertasController } from './alerta.controller';

describe('AlertasController - escopo de propriedade', () => {
  const user = { sub: 'auth' };
  let alertas: any;
  let auth: any;
  let controller: AlertasController;
  let animais: any;
  beforeEach(() => {
    alertas = { create: jest.fn(), findOne: jest.fn(), setVisto: jest.fn(), remove: jest.fn(), findAll: jest.fn(), findByAnimal: jest.fn() };
    auth = { getUserId: jest.fn().mockResolvedValue('usuario'), getUserPropriedades: jest.fn().mockResolvedValue(['permitida']), validatePropriedadeAccess: jest.fn().mockRejectedValue(new NotFoundException()) };
    animais = { buscarBufaloSimples: jest.fn() };
    controller = new (AlertasController as any)(alertas, {}, auth, animais);
  });
  it('rejeita criação em propriedade sem acesso', async () => {
    await expect((controller as any).create({ id_propriedade: 'outra' }, user)).rejects.toBeInstanceOf(NotFoundException);
    expect(alertas.create).not.toHaveBeenCalled();
  });
  it('rejeita criação com animal de outra propriedade', async () => {
    auth.validatePropriedadeAccess.mockResolvedValue(undefined);
    animais.buscarBufaloSimples.mockResolvedValue({ idPropriedade: 'outra' });
    await expect((controller as any).create({ id_propriedade: 'permitida', animal_id: 'animal' }, user)).rejects.toThrow();
    expect(alertas.create).not.toHaveBeenCalled();
  });
  it.each(['findOne', 'setVisto', 'remove'])('rejeita %s em alerta de outra propriedade', async (method) => {
    alertas.findOne.mockResolvedValue({ idPropriedade: 'outra' });
    const action = method === 'setVisto' ? (controller as any)[method]('alerta', true, user) : (controller as any)[method]('alerta', user);
    await expect(action).rejects.toBeInstanceOf(NotFoundException);
    if (method !== 'findOne') expect(alertas[method]).not.toHaveBeenCalled();
  });
  it('limita a lista global às propriedades autorizadas', async () => {
    await (controller as any).findAll(undefined, undefined, undefined, undefined, undefined, undefined, user);
    expect(alertas.findAll).toHaveBeenCalledWith(undefined, undefined, undefined, { page: undefined, limit: undefined }, ['permitida'], undefined);
  });
  it('encaminha o filtro de prioridade para a listagem', async () => {
    await (controller as any).findAll(undefined, 'ALTA', undefined, undefined, undefined, undefined, user);
    expect(alertas.findAll).toHaveBeenCalledWith(undefined, undefined, undefined, { page: undefined, limit: undefined }, ['permitida'], 'ALTA');
  });
  it('limita alertas de animal às propriedades autorizadas', async () => {
    await (controller as any).findByAnimal('animal', undefined, undefined, undefined, undefined, undefined, user);
    expect(alertas.findByAnimal).toHaveBeenCalledWith('animal', undefined, { page: undefined, limit: undefined }, undefined, undefined, ['permitida']);
  });
});
