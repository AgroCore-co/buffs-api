-- Rode com a conta administrativa e repita com a conexão de execução da API.
BEGIN READ ONLY;
SET LOCAL search_path = pg_catalog;

SELECT current_database() AS banco, session_user AS login, current_user AS papel_efetivo,
  rolbypassrls AS ignora_rls, rolsuper AS superusuario, rolcreaterole AS cria_papeis,
  has_schema_privilege(current_user, 'public', 'CREATE') AS cria_em_public,
  CASE WHEN to_regrole('buffs_api') IS NULL THEN false
       ELSE pg_has_role(current_user, to_regrole('buffs_api'), 'USAGE') END AS possui_permissoes_da_api
FROM pg_roles WHERE rolname = current_user;

SELECT rel.relname AS relacao, rel.relkind AS tipo, pg_get_userbyid(rel.relowner) AS dono,
  rel.relrowsecurity AS rls, rel.relforcerowsecurity AS rls_forcado,
  row_security_active(rel.oid) AS rls_aplicado_ao_papel_atual,
  has_table_privilege(current_user, rel.oid, 'SELECT') AS leitura,
  has_table_privilege(current_user, rel.oid, 'DELETE') AS exclusao_fisica,
  has_table_privilege(current_user, rel.oid, 'TRUNCATE') AS truncate
FROM pg_class AS rel
JOIN pg_namespace AS nsp ON nsp.oid = rel.relnamespace
WHERE nsp.nspname = 'public' AND rel.relkind IN ('r', 'p', 'v', 'm', 'f')
ORDER BY rel.relname;

SELECT papel.rolname AS papel, rel.relname AS relacao,
  has_any_column_privilege(papel.oid, rel.oid, 'SELECT') AS pode_ler_coluna,
  has_any_column_privilege(papel.oid, rel.oid, 'INSERT') AS pode_inserir,
  has_any_column_privilege(papel.oid, rel.oid, 'UPDATE') AS pode_atualizar,
  has_table_privilege(papel.oid, rel.oid, 'DELETE, TRUNCATE') AS pode_apagar
FROM pg_class AS rel
JOIN pg_namespace AS nsp ON nsp.oid = rel.relnamespace
CROSS JOIN pg_roles AS papel
WHERE nsp.nspname = 'public' AND rel.relkind IN ('r', 'p', 'v', 'm', 'f')
  AND papel.rolname IN ('anon', 'authenticated', 'service_role', 'buffs_api')
ORDER BY papel.rolname, rel.relname;

SELECT tablename, policyname, roles, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname;

SELECT p.oid::regprocedure AS rotina, p.prosecdef AS executa_como_dono,
  papel.rolname AS papel, has_function_privilege(papel.oid, p.oid, 'EXECUTE') AS pode_executar, p.proconfig AS configuracao
FROM pg_proc AS p
JOIN pg_namespace AS nsp ON nsp.oid = p.pronamespace
CROSS JOIN pg_roles AS papel
WHERE nsp.nspname = 'public' AND papel.rolname IN ('anon', 'authenticated', 'service_role', 'buffs_api')
ORDER BY p.oid::regprocedure::text, papel.rolname;

SELECT pg_get_userbyid(acl.defaclrole) AS criador, acl.defaclobjtype AS tipo, acl.defaclacl AS privilegios_padrao
FROM pg_default_acl AS acl WHERE acl.defaclnamespace IN (0, 'public'::regnamespace);

COMMIT;
