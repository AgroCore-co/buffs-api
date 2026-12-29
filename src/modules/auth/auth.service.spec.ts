import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { ConfigService } from '@nestjs/config';
import { LoggerService } from '../../core/logger/logger.service';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { AuthService } from './auth.service';

describe('AuthService e o ciclo de vida das sessões', () => {
  let servidor: Server;
  let auth: AuthService;
  let renovações: string[];

  beforeEach(async () => {
    const sessoes = new Map<string, string>();
    const refreshTokens = new Map<string, string>();
    let sequencia = 0;
    renovações = [];

    servidor = createServer(async (req, res) => {
      const url = new URL(req.url!, 'http://localhost');
      res.setHeader('content-type', 'application/json');
      if (url.pathname === '/auth/v1/logout') {
        const sessionId = sessoes.get(req.headers.authorization!.slice('Bearer '.length));
        const usuario = sessionId?.split(':')[0];
        for (const [token, sessao] of refreshTokens) {
          const encerrar = url.searchParams.get('scope') === 'local' ? sessao === sessionId : sessao.split(':')[0] === usuario;
          if (encerrar) refreshTokens.delete(token);
        }
        res.writeHead(204).end();
        return;
      }

      let corpo = '';
      for await (const trecho of req) corpo += trecho;
      const { email, refresh_token: enviado } = JSON.parse(corpo);
      let sessao = `${email}:${++sequencia}`;
      if (enviado) {
        renovações.push(enviado);
        const existente = refreshTokens.get(enviado);
        if (!existente) {
          res.writeHead(400).end(JSON.stringify({ error_code: 'refresh_token_already_used', msg: 'Already Used' }));
          return;
        }
        refreshTokens.delete(enviado);
        sessao = existente;
      }

      const usuario = sessao.split(':')[0];
      const exp = Math.floor(Date.now() / 1000) + 60;
      const encode = (valor: object) => Buffer.from(JSON.stringify(valor)).toString('base64url');
      const accessToken = `${encode({ alg: 'HS256' })}.${encode({ exp, sub: usuario, session_id: sessao })}.x`;
      const refreshToken = `refresh-${++sequencia}`;
      sessoes.set(accessToken, sessao);
      refreshTokens.set(refreshToken, sessao);
      res.end(
        JSON.stringify({
          access_token: accessToken,
          token_type: 'bearer',
          expires_in: 60,
          expires_at: exp,
          refresh_token: refreshToken,
          user: { id: usuario },
        }),
      );
    });
    await new Promise<void>((resolve, reject) => {
      servidor.once('error', reject);
      servidor.listen(0, '127.0.0.1', resolve);
    });
    const supabase = new SupabaseService(
      new ConfigService({
        SUPABASE_URL: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`,
        SUPABASE_KEY: 'chave',
        SUPABASE_SERVICE_ROLE_KEY: 'chave-admin',
      }),
    );
    auth = new AuthService(supabase, { logError: jest.fn() } as unknown as LoggerService);
  });

  afterEach(async () => {
    if (servidor?.listening) await new Promise<void>((resolve) => servidor.close(() => resolve()));
  });

  it('renova separadamente sessões de pessoas diferentes e de dois aparelhos da mesma conta', async () => {
    const a = await auth.signIn('a@exemplo.com', 'senha');
    const b = await auth.signIn('b@exemplo.com', 'senha');
    const aOutroAparelho = await auth.signIn('a@exemplo.com', 'senha');
    expect(renovações).toEqual([]);

    const a2 = await auth.refresh(a.refresh_token!);
    const b2 = await auth.refresh(b.refresh_token!);
    const aOutro2 = await auth.refresh(aOutroAparelho.refresh_token!);
    await auth.refresh(a2.refresh_token!);
    await auth.refresh(b2.refresh_token!);
    await auth.refresh(aOutro2.refresh_token!);

    expect(renovações).toEqual([
      a.refresh_token,
      b.refresh_token,
      aOutroAparelho.refresh_token,
      a2.refresh_token,
      b2.refresh_token,
      aOutro2.refresh_token,
    ]);
  });

  it('encerra apenas a sessão solicitada e responde 401 para token revogado ou inválido', async () => {
    const a = await auth.signIn('a@exemplo.com', 'senha');
    const outroAparelho = await auth.signIn('a@exemplo.com', 'senha');

    await auth.signOut(a.access_token!);

    await expect(auth.refresh(a.refresh_token!)).rejects.toMatchObject({ status: 401 });
    await expect(auth.refresh('token-invalido')).rejects.toMatchObject({ status: 401 });
    await expect(auth.refresh(outroAparelho.refresh_token!)).resolves.toMatchObject({ user: { id: 'a@exemplo.com' } });
  });
});
