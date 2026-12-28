-- Executar dentro da transação de aplicação, entre 0004 e 0005.
-- Guarda o estado anterior em esquema privado, sem incluir dados no Git.
CREATE SCHEMA IF NOT EXISTS buffs_migracao;
REVOKE ALL ON SCHEMA buffs_migracao FROM PUBLIC;
CREATE TABLE IF NOT EXISTS buffs_migracao.fase1_antes (
  tabela text NOT NULL,
  id uuid NOT NULL,
  acao text NOT NULL,
  antes jsonb NOT NULL,
  registrado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tabela, id, acao)
);

DO $$
DECLARE
  papel text;
BEGIN
  FOR papel IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'authenticator', 'service_role', 'buffs_api')
  LOOP
    EXECUTE format('REVOKE ALL ON SCHEMA buffs_migracao FROM %I', papel);
    EXECUTE format('REVOKE ALL ON TABLE buffs_migracao.fase1_antes FROM %I', papel);
  END LOOP;
END
$$;
REVOKE ALL ON TABLE buffs_migracao.fase1_antes FROM PUBLIC;

WITH acertar AS (
  SELECT d.id_reproducao AS id, to_jsonb(d) AS antes, f.id_propriedade AS fazenda
  FROM public.dadosreproducao d
  JOIN public.bufalo f ON f.id_bufalo = d.id_bufala
  LEFT JOIN public.bufalo m ON m.id_bufalo = d.id_bufalo
  LEFT JOIN public.materialgenetico s ON s.id_material = d.id_semen
  LEFT JOIN public.materialgenetico o ON o.id_material = d.id_ovulo
  WHERE d.id_propriedade IS NULL AND f.id_propriedade IS NOT NULL
    AND (d.id_bufalo IS NULL OR m.id_propriedade = f.id_propriedade)
    AND (d.id_semen IS NULL OR s.id_propriedade = f.id_propriedade)
    AND (d.id_ovulo IS NULL OR o.id_propriedade = f.id_propriedade)
), gravar AS (
  UPDATE public.dadosreproducao d SET id_propriedade = a.fazenda, updated_at = now()
  FROM acertar a WHERE d.id_reproducao = a.id RETURNING a.id, a.antes
)
INSERT INTO buffs_migracao.fase1_antes (tabela,id,acao,antes)
SELECT 'dadosreproducao',id,'propriedade_da_receptora',antes FROM gravar;

WITH acertar AS (
  SELECT c.id_ciclo_lactacao AS id, to_jsonb(c) AS antes, b.id_propriedade AS fazenda
  FROM public.ciclolactacao c JOIN public.bufalo b ON b.id_bufalo = c.id_bufala
  WHERE c.id_propriedade IS NULL AND b.id_propriedade IS NOT NULL
), gravar AS (
  UPDATE public.ciclolactacao c SET id_propriedade = a.fazenda, updated_at = now()
  FROM acertar a WHERE c.id_ciclo_lactacao = a.id RETURNING a.id, a.antes
)
INSERT INTO buffs_migracao.fase1_antes (tabela,id,acao,antes)
SELECT 'ciclolactacao',id,'propriedade_da_bufala',antes FROM gravar;

WITH incompatibilidade AS (
  SELECT b.id_bufalo AS id,to_jsonb(b) AS antes
  FROM public.bufalo b JOIN public.grupo g ON g.id_grupo=b.id_grupo
  WHERE b.id_propriedade IS NOT NULL AND g.id_propriedade IS DISTINCT FROM b.id_propriedade
), gravar AS (
  UPDATE public.bufalo b SET id_grupo=NULL, updated_at=now()
  FROM incompatibilidade i WHERE b.id_bufalo=i.id RETURNING i.id,i.antes
)
INSERT INTO buffs_migracao.fase1_antes (tabela,id,acao,antes)
SELECT 'bufalo',id,'grupo_externo_desvinculado',antes FROM gravar;

WITH incompatibilidade AS (
  SELECT c.id_coleta AS id,to_jsonb(c) AS antes
  FROM public.coleta c JOIN public.industria i ON i.id_industria=c.id_industria
  WHERE c.id_propriedade IS NOT NULL AND i.id_propriedade IS DISTINCT FROM c.id_propriedade
), gravar AS (
  UPDATE public.coleta c SET id_industria=NULL, updated_at=now()
  FROM incompatibilidade i WHERE c.id_coleta=i.id RETURNING i.id,i.antes
)
INSERT INTO buffs_migracao.fase1_antes (tabela,id,acao,antes)
SELECT 'coleta',id,'industria_externa_desvinculada',antes FROM gravar;

WITH incompatibilidade AS (
  SELECT s.id_sanit AS id,to_jsonb(s) AS antes
  FROM public.dadossanitarios s
  JOIN public.bufalo b ON b.id_bufalo=s.id_bufalo
  JOIN public.medicacoes m ON m.id_medicacao=s.id_medicao
  WHERE b.id_propriedade IS NOT NULL AND m.id_propriedade IS DISTINCT FROM b.id_propriedade
), gravar AS (
  UPDATE public.dadossanitarios s SET id_medicao=NULL, updated_at=now()
  FROM incompatibilidade i WHERE s.id_sanit=i.id RETURNING i.id,i.antes
)
INSERT INTO buffs_migracao.fase1_antes (tabela,id,acao,antes)
SELECT 'dadossanitarios',id,'medicacao_externa_desvinculada',antes FROM gravar;

-- Registros sem evidência de propriedade só saem das tabelas operacionais
-- se nenhum vínculo depender deles. O JSON integral é retido para recuperação.
DO $$
DECLARE
  origem record;
  linha record;
  chave record;
  referenciado boolean;
BEGIN
  FOR origem IN SELECT * FROM (VALUES ('bufalo','id_bufalo'), ('ciclolactacao','id_ciclo_lactacao')) AS fonte(tabela, id)
  LOOP
    FOR linha IN EXECUTE format('SELECT %I AS id, to_jsonb(t) AS antes FROM public.%I t WHERE id_propriedade IS NULL', origem.id, origem.tabela)
    LOOP
      IF origem.tabela = 'ciclolactacao' AND linha.antes->>'id_bufala' IS NOT NULL THEN
        RAISE EXCEPTION 'Ciclo sem propriedade com animal ainda vinculado precisa ser conciliado';
      END IF;
      FOR chave IN
        SELECT con.conrelid::regclass AS filha,
          string_agg(format('f.%I = p.%I', filha.attname, pai.attname), ' AND ') AS condicao
        FROM pg_constraint con
        CROSS JOIN LATERAL unnest(con.conkey, con.confkey) AS cols(filha,pai)
        JOIN pg_attribute filha ON filha.attrelid=con.conrelid AND filha.attnum=cols.filha
        JOIN pg_attribute pai ON pai.attrelid=con.confrelid AND pai.attnum=cols.pai
        WHERE con.contype='f' AND con.confrelid=to_regclass('public.' || origem.tabela)
        GROUP BY con.oid, con.conrelid
      LOOP
        EXECUTE format(
          'SELECT EXISTS (SELECT FROM %s f JOIN public.%I p ON %s WHERE p.%I=$1)',
          chave.filha, origem.tabela, chave.condicao, origem.id
        ) INTO referenciado USING linha.id;
        IF referenciado THEN
          RAISE EXCEPTION 'Registro órfão em % ainda é referenciado por %', origem.tabela, chave.filha;
        END IF;
      END LOOP;
      INSERT INTO buffs_migracao.fase1_antes (tabela,id,acao,antes)
      VALUES (origem.tabela,linha.id,'orfao_arquivado',linha.antes);
      EXECUTE format('DELETE FROM public.%I WHERE %I=$1', origem.tabela,origem.id) USING linha.id;
    END LOOP;
  END LOOP;
END
$$;

-- Preserva o brinco no cadastro mais antigo de cada grupo. Os demais animais
-- recebem identificadores provisórios livres, sem fusão de cadastros.
DO $$
DECLARE
  item record;
  candidato text;
  tentativa integer := 0;
BEGIN
  FOR item IN
    SELECT * FROM (
      SELECT b.id_bufalo,b.id_propriedade,b.brinco,to_jsonb(b) AS antes,
        row_number() OVER (
          PARTITION BY b.id_propriedade, lower(btrim(b.brinco))
          ORDER BY b.created_at NULLS LAST,b.id_bufalo
        ) AS ordem
      FROM public.bufalo b WHERE b.deleted_at IS NULL AND btrim(b.brinco)<>''
    ) AS ativos WHERE ativos.ordem>1 ORDER BY ativos.id_propriedade,ativos.id_bufalo
  LOOP
    LOOP
      tentativa := tentativa + 1;
      IF tentativa>9999999 THEN RAISE EXCEPTION 'Faixa provisória de brincos esgotada'; END IF;
      candidato := 'LEG' || lpad(tentativa::text,7,'0');
      EXIT WHEN NOT EXISTS (
        SELECT FROM public.bufalo b WHERE b.id_propriedade=item.id_propriedade
          AND lower(btrim(b.brinco))=lower(candidato)
      );
    END LOOP;
    INSERT INTO buffs_migracao.fase1_antes (tabela,id,acao,antes)
    VALUES ('bufalo',item.id_bufalo,'brinco_provisorio',item.antes);
    UPDATE public.bufalo
    SET brinco=candidato, brinco_original=COALESCE(brinco_original,item.brinco), updated_at=now()
    WHERE id_bufalo=item.id_bufalo;
  END LOOP;
END
$$;
