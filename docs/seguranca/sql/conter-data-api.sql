-- Contenção para acesso exclusivo pela API NestJS. Executar como administrador.
-- Antes de aplicar, registrar RLS, políticas e ACLs atuais para rollback fiel.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Não substituir políticas existentes sem revisão.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = ANY (ARRAY['alertas', 'alimentacaodef', 'alimregistro', 'bufalo', 'ciclolactacao', 'coleta', 'dadoslactacao', 'dadosreproducao', 'dadossanitarios', 'dadoszootecnicos', 'endereco', 'estoqueleite', 'etl_jobs', 'grupo', 'industria', 'lote', 'materialgenetico', 'medicacoes', 'movlote', 'propriedade', 'raca', 'usuario', 'usuariopropriedade'])) THEN
    RAISE EXCEPTION 'Políticas existentes exigem revisão antes da contenção';
  END IF;
END $$;

ALTER TABLE public.alertas ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.alertas FROM anon, authenticated;
ALTER TABLE public.alimentacaodef ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.alimentacaodef FROM anon, authenticated;
ALTER TABLE public.alimregistro ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.alimregistro FROM anon, authenticated;
ALTER TABLE public.bufalo ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.bufalo FROM anon, authenticated;
ALTER TABLE public.ciclolactacao ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.ciclolactacao FROM anon, authenticated;
ALTER TABLE public.coleta ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.coleta FROM anon, authenticated;
ALTER TABLE public.dadoslactacao ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.dadoslactacao FROM anon, authenticated;
ALTER TABLE public.dadosreproducao ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.dadosreproducao FROM anon, authenticated;
ALTER TABLE public.dadossanitarios ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.dadossanitarios FROM anon, authenticated;
ALTER TABLE public.dadoszootecnicos ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.dadoszootecnicos FROM anon, authenticated;
ALTER TABLE public.endereco ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.endereco FROM anon, authenticated;
ALTER TABLE public.estoqueleite ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.estoqueleite FROM anon, authenticated;
ALTER TABLE public.etl_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.etl_jobs FROM anon, authenticated;
ALTER TABLE public.grupo ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.grupo FROM anon, authenticated;
ALTER TABLE public.industria ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.industria FROM anon, authenticated;
ALTER TABLE public.lote ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.lote FROM anon, authenticated;
ALTER TABLE public.materialgenetico ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.materialgenetico FROM anon, authenticated;
ALTER TABLE public.medicacoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.medicacoes FROM anon, authenticated;
ALTER TABLE public.movlote ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.movlote FROM anon, authenticated;
ALTER TABLE public.propriedade ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.propriedade FROM anon, authenticated;
ALTER TABLE public.raca ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.raca FROM anon, authenticated;
ALTER TABLE public.usuario ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.usuario FROM anon, authenticated;
ALTER TABLE public.usuariopropriedade ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.usuariopropriedade FROM anon, authenticated;

-- As funções usam apenas funções e tipos nativos do PostgreSQL.
ALTER FUNCTION public.generate_possible_discard_milk() SET search_path = pg_catalog;
ALTER FUNCTION public.generate_optimal_milk() SET search_path = pg_catalog;
ALTER FUNCTION public.generate_discard_milk() SET search_path = pg_catalog;
ALTER FUNCTION public.generate_medium_milk() SET search_path = pg_catalog;
ALTER FUNCTION public.generate_good_milk() SET search_path = pg_catalog;

-- REVOKE direto não remove privilégios herdados ou concedidos a PUBLIC.
-- Abortar toda a transação se ainda houver qualquer acesso efetivo.
DO $$
DECLARE tabela record; papel text; permissao text;
BEGIN
  FOR tabela IN SELECT c.oid, c.relname FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = ANY (ARRAY['alertas', 'alimentacaodef', 'alimregistro', 'bufalo', 'ciclolactacao', 'coleta', 'dadoslactacao', 'dadosreproducao', 'dadossanitarios', 'dadoszootecnicos', 'endereco', 'estoqueleite', 'etl_jobs', 'grupo', 'industria', 'lote', 'materialgenetico', 'medicacoes', 'movlote', 'propriedade', 'raca', 'usuario', 'usuariopropriedade'])
  LOOP
    FOREACH papel IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      FOREACH permissao IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
        IF has_table_privilege(papel, tabela.oid, permissao) THEN
          RAISE EXCEPTION 'Acesso herdado ou público permanece: % em % para %', permissao, tabela.relname, papel;
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
END $$;

COMMIT;
