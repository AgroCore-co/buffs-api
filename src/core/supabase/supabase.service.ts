import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

@Injectable()
export class SupabaseService {
  private readonly supabaseUrl: string;
  private readonly supabaseKey: string;
  private readonly adminSupabase: SupabaseClient;

  constructor(private readonly configService: ConfigService) {
    const supabaseUrl = this.configService.get<string>('SUPABASE_URL');
    const supabaseKey = this.configService.get<string>('SUPABASE_KEY');
    const supabaseServiceRoleKey = this.configService.get<string>('SUPABASE_SERVICE_ROLE_KEY');

    if (!supabaseUrl || !supabaseKey) {
      throw new Error('Supabase URL e Key deve ser fornecido!');
    }

    if (!supabaseServiceRoleKey) {
      throw new Error('Supabase Service Role Key deve ser fornecida para operações administrativas!');
    }

    this.supabaseUrl = supabaseUrl;
    this.supabaseKey = supabaseKey;

    // Cliente admin (para operações administrativas como createUser)
    this.adminSupabase = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  createAuthClient(): SupabaseClient {
    // Cada operação de autenticação recebe seu próprio estado de sessão.
    return createClient(this.supabaseUrl, this.supabaseKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
  }

  getAdminClient(): SupabaseClient {
    return this.adminSupabase;
  }
}
