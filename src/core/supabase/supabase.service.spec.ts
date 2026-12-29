import { createClient } from '@supabase/supabase-js';
import { SupabaseService } from './supabase.service';

jest.mock('@supabase/supabase-js', () => ({ createClient: jest.fn(() => ({})) }));

describe('SupabaseService - sessões', () => {
  it('isola o estado de autenticação de cada operação', () => {
    const values: Record<string, string> = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_KEY: 'public', SUPABASE_SERVICE_ROLE_KEY: 'secret' };
    const service = new SupabaseService({ get: (key: string) => values[key] } as any);
    const first = service.createAuthClient();
    const second = service.createAuthClient();
    expect(first).not.toBe(second);
    expect(createClient).toHaveBeenLastCalledWith(values.SUPABASE_URL, values.SUPABASE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
  });
});
