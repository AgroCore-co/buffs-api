import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { LoggerService } from '../../core/logger/logger.service';
import { UsuarioRepositoryDrizzle } from '../usuario/repositories/usuario.repository.drizzle';

@Injectable()
export class SupabaseStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    private readonly configService: ConfigService,
    private readonly usuarioRepository: UsuarioRepositoryDrizzle,
    private readonly logger: LoggerService,
  ) {
    const supabaseJwtSecret = configService.get<string>('SUPABASE_JWT_SECRET');

    if (!supabaseJwtSecret) {
      throw new Error('A variável de ambiente SUPABASE_JWT_SECRET não foi definida.');
    }

    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: supabaseJwtSecret,
    });
  }

  async validate(payload: any) {
    if (!payload.sub) {
      this.logger.logError(new Error('Token sem sub'), {
        module: 'Auth',
        method: 'validate',
      });
      throw new UnauthorizedException('Token inválido');
    }

    let usuario: Awaited<ReturnType<UsuarioRepositoryDrizzle['resolverIdentidade']>>;
    try {
      usuario = await this.usuarioRepository.resolverIdentidade(payload.sub);
    } catch (err) {
      this.logger.logError(err, {
        module: 'Auth',
        method: 'validate',
        context: 'exception',
        auth_id: payload.sub,
      });
      throw new UnauthorizedException('Erro ao validar usuário');
    }
    if (!usuario) {
      throw new UnauthorizedException('Perfil de usuário não encontrado.');
    }

    return {
      ...payload,
      id: payload.sub,
      cargo: usuario.cargo,
      id_usuario: usuario.idUsuario,
      nome: usuario.nome,
    };
  }
}
