import { ConfigService } from '@nestjs/config';
import { NEVER, of, throwError } from 'rxjs';
import { IaClient } from './ia-client';

describe('IaClient', () => {
  const consulta = {
    rota: '/previsao-ciclo/animal' as const, usuario: 'auth-teste', propriedade: 'propriedade-a',
    validar: (dados: Record<string, unknown>) => dados.idBufala === 'animal',
  };
  const montar = () => {
    const http = { get: jest.fn().mockReturnValue(of({ data: { idBufala: 'animal' } })) };
    const buscar = jest.fn().mockResolvedValue({ idOrganizacao: 'organizacao-a' });
    const database = { db: { query: { propriedade: { findFirst: buscar } } } };
    const config = new ConfigService({ IA_API_URL: 'http://ia.local:8000/', IA_INTERNAL_KEY: 'chave-teste' });
    return { cliente: new IaClient(http as any, config, database as any), http, buscar };
  };

  it('obtém a organização da propriedade autorizada e bloqueia redirecionamentos', async () => {
    const { cliente, http } = montar();
    await expect(cliente.consultar(consulta)).resolves.toEqual({ idBufala: 'animal' });
    expect(http.get).toHaveBeenCalledWith('http://ia.local:8000/previsao-ciclo/animal', expect.objectContaining({
      maxRedirects: 0,
      headers: { 'x-internal-key': 'chave-teste', 'x-user-id': 'auth-teste',
        'x-organizacao-id': 'organizacao-a', 'x-propriedade-id': 'propriedade-a' },
    }));
  });

  it('bloqueia a chamada após perda de visibilidade da propriedade', async () => {
    const { cliente, http, buscar } = montar();
    buscar.mockResolvedValue(undefined);
    await expect(cliente.consultar(consulta)).rejects.toMatchObject({ status: 403 });
    expect(http.get).not.toHaveBeenCalled();
  });

  it('rejeita identidade divergente e sanitiza erros do serviço', async () => {
    const { cliente, http } = montar();
    http.get.mockReturnValueOnce(of({ data: { idBufala: 'outro' } }));
    await expect(cliente.consultar(consulta)).rejects.toMatchObject({ status: 502 });
    http.get.mockReturnValueOnce(throwError(() => ({ response: { status: 403, data: { segredo: 'privado' } } })));
    await expect(cliente.consultar(consulta)).rejects.toMatchObject({
      status: 403, message: 'O serviço de IA recusou a consulta.',
    });
    http.get.mockReturnValueOnce(throwError(() => ({ response: { status: 401 } })));
    await expect(cliente.consultar(consulta)).rejects.toMatchObject({ status: 401 });
    http.get.mockReturnValueOnce(NEVER);
    await expect(cliente.consultar({ ...consulta, timeoutMs: 5 })).rejects.toMatchObject({ status: 503 });
  });
});
