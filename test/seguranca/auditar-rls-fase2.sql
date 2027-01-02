-- Auditoria somente leitura. Informe -v login_api=<login restrito da API>.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;
SELECT set_config('buffs.audit_login', :'login_api', true) AS login_auditado;

DO $$
DECLARE
  login_api name := current_setting('buffs.audit_login');
  papel_api oid := 'buffs_api'::regrole;
  rebanho text[] := ARRAY['bufalo','grupo','lote'];
  operacionais text[] := ARRAY[
    'alertas','alimentacaodef','alimregistro','ciclolactacao','coleta','dadoslactacao','dadosreproducao',
    'dadossanitarios','dadoszootecnicos','estoqueleite','industria','materialgenetico','medicacoes','movlote'
  ];
  compartimentadas text[] := ARRAY['endereco','organizacao','propriedade','usuario','usuarioorganizacao','usuariopropriedade'];
  internas text[] := ARRAY['conviteorganizacao','convitepropriedade'];
  historico text[] := ARRAY['auditoriaorganizacao','auditoriapropriedade'];
  tabelas text[] := rebanho || operacionais || compartimentadas || internas || historico || ARRAY['raca','alertaleitura'];
  tabela text;
  relacao oid;
  dono oid;
  rls boolean;
  papel name;
  privilegio text;
  colunas_update text[];
  coluna name;
  politicas_esperadas text[];
  politicas_atuais text[];
  rotina record;
  rotinas_esperadas text[] := ARRAY[
    'buffs_aceitar_convite', 'buffs_administra_perfil', 'buffs_alterar_cargo_organizacao',
    'buffs_auditar_convite', 'buffs_auditar_vinculos_organizacao',
    'buffs_autoria_operacao', 'buffs_cancelar_convite', 'buffs_cargo_organizacao',
    'buffs_criar_organizacao', 'buffs_criar_perfil_proprietario', 'buffs_edita_endereco',
    'buffs_emitir_convite', 'buffs_endereco_atual_do_perfil', 'buffs_endereco_para_propriedade',
    'buffs_existe_perfil', 'buffs_gere_membros', 'buffs_gere_vinculo_propriedade',
    'buffs_indexar_propriedades_auditoria', 'buffs_le_endereco',
    'buffs_listar_convites', 'buffs_listar_convites_emitidos', 'buffs_listar_membros_propriedades',
    'buffs_paginar_convites_emitidos', 'buffs_paginar_membros_propriedades',
    'buffs_propriedades_para_jobs', 'buffs_remover_membro_organizacao', 'buffs_remover_propriedade',
    'buffs_resolver_identidade',
    'buffs_restaurar_propriedade', 'buffs_sair_organizacao', 'buffs_titular_para_job_queda', 'buffs_transferir_titularidade'
  ];
  rotinas_atuais text[];
BEGIN
  IF NOT EXISTS (
    SELECT FROM pg_roles WHERE rolname = login_api AND rolcanlogin
      AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)
      AND pg_has_role(oid, papel_api, 'USAGE')
  ) OR EXISTS (
    SELECT FROM pg_roles r WHERE (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
      AND (pg_has_role(login_api, r.oid, 'SET') OR pg_has_role(login_api, r.oid, 'USAGE'))
  ) OR has_schema_privilege(login_api, 'public', 'CREATE') THEN
    RAISE EXCEPTION 'O login informado não é um papel restrito da API.';
  END IF;

  IF to_regclass('public.etl_jobs') IS NOT NULL THEN
    tabelas := tabelas || ARRAY['etl_jobs'];
  END IF;
  FOR tabela IN
    SELECT c.relname FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p','v','m','f')
      AND c.relname <> ALL(tabelas)
  LOOP
    RAISE EXCEPTION 'Relação public.% precisa ser classificada na auditoria.', tabela;
  END LOOP;

  FOREACH tabela IN ARRAY tabelas LOOP
    SELECT c.oid, c.relowner, c.relrowsecurity INTO relacao, dono, rls FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relname = tabela AND c.relkind IN ('r','p');
    IF NOT FOUND OR NOT rls OR pg_has_role(login_api, dono, 'SET') OR pg_has_role(login_api, dono, 'USAGE') THEN
      RAISE EXCEPTION 'RLS ausente ou contornável pelo login em public.%.', tabela;
    END IF;

    IF EXISTS (
      SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) acl
      WHERE c.oid = relacao AND acl.grantee = 0
      UNION ALL
      SELECT FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) acl
      WHERE a.attrelid = relacao AND a.attnum > 0 AND NOT a.attisdropped AND acl.grantee = 0
    ) THEN
      RAISE EXCEPTION 'PUBLIC tem privilégio de tabela ou coluna em public.%.', tabela;
    END IF;
    FOR papel IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','authenticator') LOOP
      IF pg_has_role(papel, papel_api, 'MEMBER') OR pg_has_role(papel, login_api, 'MEMBER')
        OR has_table_privilege(papel, relacao, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')
        OR has_any_column_privilege(papel, relacao, 'SELECT, INSERT, UPDATE, REFERENCES') THEN
        RAISE EXCEPTION 'Privilégio inesperado de % em public.%.', papel, tabela;
      END IF;
    END LOOP;

    FOREACH privilegio IN ARRAY ARRAY['SELECT','INSERT'] LOOP
      IF has_table_privilege(login_api, relacao, privilegio) IS DISTINCT FROM
        (tabela <> 'etl_jobs' AND tabela <> ALL(internas) AND (privilegio = 'SELECT' OR (tabela <> 'organizacao' AND tabela <> ALL(historico))))
        OR has_any_column_privilege(login_api, relacao, privilegio) IS DISTINCT FROM
        (tabela <> 'etl_jobs' AND tabela <> ALL(internas) AND (privilegio = 'SELECT' OR (tabela <> 'organizacao' AND tabela <> ALL(historico)))) THEN
        RAISE EXCEPTION 'Privilégio % inesperado da API em public.%.', privilegio, tabela;
      END IF;
    END LOOP;
    IF has_table_privilege(login_api, relacao, 'TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')
      OR has_any_column_privilege(login_api, relacao, 'REFERENCES')
      OR has_table_privilege(login_api, relacao, 'DELETE WITH GRANT OPTION')
      OR has_any_column_privilege(login_api, relacao, 'SELECT WITH GRANT OPTION, INSERT WITH GRANT OPTION, UPDATE WITH GRANT OPTION')
      OR has_table_privilege(login_api, relacao, 'DELETE') IS DISTINCT FROM (tabela IN ('usuarioorganizacao','usuariopropriedade')) THEN
      RAISE EXCEPTION 'Privilégio administrativo ou DELETE inesperado da API em public.%.', tabela;
    END IF;

    colunas_update := CASE tabela
      WHEN 'endereco' THEN ARRAY['pais','estado','cidade','bairro','rua','cep','numero','ponto_referencia','deleted_at']
      WHEN 'propriedade' THEN ARRAY['nome','p_abcb','tipo_manejo','updated_at']
      WHEN 'alertaleitura' THEN ARRAY['visto','atualizado_em']
      WHEN 'usuario' THEN ARRAY['nome','telefone','id_endereco','updated_at']
      WHEN 'usuariopropriedade' THEN ARRAY['cargo']
      WHEN 'organizacao' THEN ARRAY[]::text[]
      WHEN 'etl_jobs' THEN ARRAY[]::text[]
      WHEN 'conviteorganizacao' THEN ARRAY[]::text[]
      WHEN 'convitepropriedade' THEN ARRAY[]::text[]
      WHEN 'auditoriaorganizacao' THEN ARRAY[]::text[]
      WHEN 'auditoriapropriedade' THEN ARRAY[]::text[]
      ELSE NULL
    END;
    IF has_table_privilege(login_api, relacao, 'UPDATE') IS DISTINCT FROM (colunas_update IS NULL) THEN
      RAISE EXCEPTION 'Privilégio UPDATE de tabela inesperado da API em public.%.', tabela;
    END IF;
    FOR coluna IN SELECT attname FROM pg_attribute WHERE attrelid = relacao AND attnum > 0 AND NOT attisdropped LOOP
      IF has_column_privilege(login_api, relacao, coluna, 'UPDATE') IS DISTINCT FROM
        (colunas_update IS NULL OR coluna = ANY(colunas_update)) THEN
        RAISE EXCEPTION 'Privilégio UPDATE inesperado da API em public.%.%.', tabela, coluna;
      END IF;
    END LOOP;

    politicas_esperadas := CASE
      WHEN tabela IN ('raca','alertaleitura') OR tabela = ANY(historico) THEN ARRAY[]::text[]
      WHEN tabela = ANY(internas) THEN ARRAY[]::text[]
      WHEN tabela = 'etl_jobs' THEN ARRAY['buffs_api_bloqueia_etl:*']
      WHEN tabela = ANY(rebanho) THEN ARRAY['buffs_api_escopo_rebanho:*']
      WHEN tabela = ANY(operacionais) THEN ARRAY['buffs_api_escopo_propriedade:*']
      WHEN tabela = 'endereco' THEN ARRAY['buffs_api_cria_endereco:a','buffs_api_edita_endereco:w','buffs_api_le_endereco:r']
      WHEN tabela = 'organizacao' THEN ARRAY['buffs_api_le_organizacao:r']
      WHEN tabela = 'propriedade' THEN ARRAY['buffs_api_cria_propriedade:a','buffs_api_edita_propriedade:w','buffs_api_le_propriedade:r']
      WHEN tabela = 'usuario' THEN ARRAY['buffs_api_cria_perfil_funcionario:a','buffs_api_edita_perfil:w','buffs_api_le_perfil:r']
      WHEN tabela = 'usuarioorganizacao' THEN ARRAY['buffs_api_cria_vinculo_org:a','buffs_api_le_vinculo_org:r','buffs_api_revoga_vinculo_org:d','buffs_api_trava_vinculo_org:w']
      WHEN tabela = 'usuariopropriedade' THEN ARRAY['buffs_api_cria_vinculo_propriedade:a','buffs_api_edita_vinculo_propriedade:w','buffs_api_le_vinculo_propriedade:r','buffs_api_revoga_vinculo_propriedade:d']
    END;
    SELECT COALESCE(array_agg(polname || ':' || polcmd::text ORDER BY polname), ARRAY[]::text[])
      INTO politicas_atuais FROM pg_policy WHERE polrelid = relacao AND NOT polpermissive;
    IF politicas_atuais IS DISTINCT FROM politicas_esperadas OR EXISTS (
      SELECT FROM pg_policy WHERE polrelid = relacao AND polroles IS DISTINCT FROM ARRAY[papel_api]
    ) OR (
      SELECT coalesce(array_agg(polname || ':' || polcmd::text ORDER BY polname), ARRAY[]::text[])
      FROM pg_policy WHERE polrelid = relacao AND polpermissive
    ) IS DISTINCT FROM (
      CASE WHEN tabela = 'etl_jobs' OR tabela = ANY(internas) THEN ARRAY[]::text[]
        WHEN tabela = 'auditoriaorganizacao' THEN ARRAY['buffs_api_le_auditoria_org:r']
        WHEN tabela = 'auditoriapropriedade' THEN ARRAY['buffs_api_le_auditoria_propriedade:r']
        WHEN tabela = 'alertaleitura' THEN ARRAY['buffs_api_leitura_do_alerta:*']
        ELSE ARRAY['buffs_api_operacao:*']
      END
    ) THEN
      RAISE EXCEPTION 'Políticas fora da configuração esperada em public.%.', tabela;
    END IF;
  END LOOP;

  FOR papel IN SELECT rolname FROM pg_roles
    WHERE rolname IN ('buffs_api','anon','authenticated','authenticator','service_role') OR rolname = login_api
  LOOP
    IF has_function_privilege(papel, 'public.buffs_validar_escopo_convite(uuid, uuid, uuid[], varchar[])', 'EXECUTE') THEN
      RAISE EXCEPTION 'Papel % pode executar a função interna dos convites.', papel;
    END IF;
    IF has_function_privilege(papel, 'public.buffs_propriedades_da_auditoria(uuid, jsonb)', 'EXECUTE') THEN
      RAISE EXCEPTION 'Papel % pode executar a função interna da auditoria.', papel;
    END IF;
    IF has_function_privilege(papel, 'public.buffs_vinculos_ativos_membros(uuid, uuid, varchar)', 'EXECUTE') THEN
      RAISE EXCEPTION 'Papel % pode executar a função interna dos vínculos.', papel;
    END IF;
    IF has_function_privilege(papel, 'public.buffs_travar_administracao_organizacao()', 'EXECUTE')
      OR has_function_privilege(papel, 'public.buffs_travar_organizacao_ativa()', 'EXECUTE')
      OR has_function_privilege(papel, 'public.buffs_exigir_outro_admin(uuid, uuid)', 'EXECUTE') THEN
      RAISE EXCEPTION 'Papel % pode executar funções internas de administração da organização.', papel;
    END IF;
  END LOOP;

  SELECT array_agg(proname::text ORDER BY proname) INTO rotinas_atuais
  FROM pg_proc WHERE pronamespace = 'public'::regnamespace AND prosecdef;
  IF rotinas_atuais IS DISTINCT FROM rotinas_esperadas THEN
    RAISE EXCEPTION 'Inventário de funções privilegiadas divergente: %.', rotinas_atuais;
  END IF;
  FOR rotina IN SELECT oid, proname, proowner, proconfig, proacl FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace AND prosecdef
  LOOP
    IF rotina.proconfig IS DISTINCT FROM (CASE
      WHEN rotina.proname IN ('buffs_paginar_convites_emitidos','buffs_paginar_membros_propriedades')
        THEN ARRAY['search_path=pg_catalog','plan_cache_mode=force_custom_plan']
      ELSE ARRAY['search_path=pg_catalog'] END)
      OR pg_has_role(login_api, rotina.proowner, 'SET') OR pg_has_role(login_api, rotina.proowner, 'USAGE')
      OR EXISTS (SELECT FROM aclexplode(coalesce(rotina.proacl, acldefault('f', rotina.proowner))) acl WHERE acl.grantee = 0)
      OR has_function_privilege(login_api, rotina.oid, 'EXECUTE') IS DISTINCT FROM
        (rotina.proname NOT IN ('buffs_auditar_convite','buffs_auditar_vinculos_organizacao','buffs_indexar_propriedades_auditoria')) THEN
      RAISE EXCEPTION 'Função privilegiada com configuração inesperada: %.', rotina.oid::regprocedure;
    END IF;
    FOR papel IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','authenticator','service_role') LOOP
      IF has_function_privilege(papel, rotina.oid, 'EXECUTE') THEN
        RAISE EXCEPTION 'Papel % pode executar a função privilegiada %.', papel, rotina.oid::regprocedure;
      END IF;
    END LOOP;
  END LOOP;
END
$$;

SET LOCAL ROLE :"login_api";
DO $$
DECLARE
  tabela record;
  total bigint;
BEGIN
  FOR tabela IN SELECT c.oid, c.relname FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p') LOOP
    IF NOT row_security_active(tabela.oid) THEN
      RAISE EXCEPTION 'RLS inativo para o login em public.%.', tabela.relname;
    END IF;
    IF tabela.relname NOT IN ('etl_jobs','raca','conviteorganizacao','convitepropriedade') THEN
      EXECUTE format('SELECT count(*) FROM public.%I', tabela.relname) INTO total;
      IF total <> 0 THEN
        RAISE EXCEPTION 'public.% expôs % linhas sem contexto.', tabela.relname, total;
      END IF;
    END IF;
  END LOOP;
END
$$;

SELECT c.relname AS tabela,
  CASE WHEN c.relname = 'raca' THEN 'catálogo global' WHEN c.relname = 'etl_jobs' THEN 'bloqueado'
       WHEN c.relname IN ('conviteorganizacao','convitepropriedade') THEN 'apenas por função'
       ELSE 'escopo autorizado' END AS escopo,
  row_security_active(c.oid) AS rls_ativo,
  has_table_privilege(current_user, c.oid, 'SELECT') AS leitura,
  has_table_privilege(current_user, c.oid, 'INSERT') AS insercao,
  CASE WHEN has_table_privilege(current_user, c.oid, 'UPDATE') THEN 'tabela'
       WHEN has_any_column_privilege(current_user, c.oid, 'UPDATE') THEN 'colunas'
       ELSE 'bloqueada' END AS atualizacao,
  has_table_privilege(current_user, c.oid, 'DELETE') AS exclusao_fisica
FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p')
ORDER BY 1;
ROLLBACK;
