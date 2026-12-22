import { HealthController } from './health.controller';

describe('saúde da API sem fila de alertas', () => {
  it('não depende de RabbitMQ para verificar a saúde detalhada', async () => {
    const controller = new (HealthController as any)({ check: jest.fn().mockRejectedValue(new Error('fila indisponível')) });
    const result = await controller.checkDetailed();
    expect(result.status).toBe('ok');
    expect(result.services).not.toHaveProperty('rabbitmq');
  });
});
