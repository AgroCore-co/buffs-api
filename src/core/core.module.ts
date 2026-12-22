import { Global, Module, forwardRef } from '@nestjs/common';
import { LoggerModule } from './logger/logger.module';
import { SupabaseModule } from './supabase/supabase.module';
import { CacheConfigModule } from './cache/cache.module';
import { DatabaseModule } from './database/database.module';
import { UserMappingService } from './services/user-mapping.service';
import { AuthHelperService } from './services/auth-helper.service';
import { PropertyExistsGuard } from './guards/property-exists.guard';
import { UsuarioModule } from '../modules/usuario/usuario.module';

@Global()
@Module({
  imports: [LoggerModule, SupabaseModule, CacheConfigModule, DatabaseModule, forwardRef(() => UsuarioModule)],
  providers: [UserMappingService, AuthHelperService, PropertyExistsGuard],
  exports: [
    LoggerModule,
    SupabaseModule,
    CacheConfigModule,
    DatabaseModule,
    UserMappingService,
    AuthHelperService,
    PropertyExistsGuard,
  ],
})
export class CoreModule {}
