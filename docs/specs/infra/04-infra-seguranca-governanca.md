# INFRA - Seguranca e Governanca

## INFRA-SEC-001 - Credenciais padrao sao explicitamente restritas ao ambiente local

- Contexto de negocio:
  Seguranca operacional exige separar credenciais de desenvolvimento e producao.

- Regra principal:
  Documentacao deve deixar explicito que credenciais default nao podem ser usadas em producao.

- Excecoes:
  Sem excecoes.

- Erros esperados:
  Reuso de credenciais fracas em ambiente externo pode permitir acesso nao autorizado.

- Criterio de aceite:
  README de infra contem alerta de seguranca e exemplos de credenciais apenas para desenvolvimento local.

- Rastreabilidade para codigo e testes:
  infra/README.md
  infra/docker-compose.yml

- Status:
  implementada

## INFRA-SEC-002 - Segmentacao de rede separa ambiente local e producao

- Contexto de negocio:
  Isolamento de rede reduz acoplamento entre stacks e melhora previsibilidade de resolucao de servico.

- Regra principal:
  Cada compose deve declarar bridge network nomeada para seu ambiente.

- Excecoes:
  Sem excecoes.

- Erros esperados:
  Sem redes nomeadas, pode haver conflito com stacks paralelas no mesmo host.

- Criterio de aceite:
  Compose local usa nome de rede proprio e compose de producao usa nome distinto.

- Rastreabilidade para codigo e testes:
  infra/docker-compose.yml
  infra/docker-compose.prod.yml

- Status:
  implementada

## INFRA-SEC-003 - Producao minimiza exposicao externa de portas de infraestrutura

- Contexto de negocio:
  Reduzir superficies externas de administracao diminui risco de acesso indevido.

- Regra principal:
  Compose de producao deve manter apenas portas necessarias publicadas e evitar UI administrativa do broker.

- Excecoes:
  Sem excecoes.

- Erros esperados:
  Exposicao de portas administrativas facilita tentativa de acesso nao autorizado.

- Criterio de aceite:
  Em producao, rabbitmq nao publica 15672 e a porta 5672 fica apenas na rede interna do compose.

- Rastreabilidade para codigo e testes:
  infra/docker-compose.prod.yml

- Status:
  implementada

## INFRA-SEC-004 - Servico de IA interno evita exposicao ao host

- Contexto de negocio:
  A IA agora roda dentro do compose, reduzindo a superficie de rede exposta.

- Regra principal:
  Compose de producao deve manter buffs-ia acessivel apenas via hostname interno.

- Excecoes:
  Sem excecoes.

- Erros esperados:
  Expor IA no host quebra o isolamento e amplia a superficie de ataque.

- Criterio de aceite:
  buffs-api define IA_API_URL com hostname interno e nao usa extra_hosts para host-gateway.

- Rastreabilidade para codigo e testes:
  infra/docker-compose.prod.yml

- Status:
  implementada

## INFRA-SEC-005 - Gestao de secrets em producao ainda depende de variaveis em arquivo de ambiente

- Contexto de negocio:
  Segredos operacionais devem seguir politica de armazenamento seguro e rotacao controlada.

- Regra principal:
  Producao deveria preferir mecanismo dedicado de segredo (ex.: secret manager do orquestrador) em vez de dependencia exclusiva de .env.

- Excecoes:
  Sem excecoes.

- Erros esperados:
  Exposicao acidental de arquivo de ambiente compromete credenciais de infraestrutura.

- Criterio de aceite:
  README recomenda secrets manager para producao, enquanto manifests ainda dependem de env_file para bootstrap.

- Rastreabilidade para codigo e testes:
  infra/README.md
  infra/docker-compose.prod.yml

- Status:
  parcial

## INFRA-TEST-001 - Nao ha cobertura automatizada dedicada para seguranca e compliance de manifests

- Contexto de negocio:
  Regras de hardening e compliance de compose precisam verificacao continua para evitar drift.

- Regra principal:
  Repositorio deveria ter checks automatizados de policy/lint para manifests de infraestrutura.

- Excecoes:
  Sem excecoes.

- Erros esperados:
  Configuracoes inseguras podem entrar em revisao sem deteccao automatica.

- Criterio de aceite:
  No estado atual, nao foram encontradas validacoes automatizadas especificas para policy de infra.

- Rastreabilidade para codigo e testes:
  infra/docker-compose.yml
  infra/docker-compose.prod.yml
  infra/README.md

- Status:
  parcial

### Identidade, vínculos e cache de autorização

- O `sub` do JWT autenticado identifica a conta; quando presente, a API deve resolver o perfil exclusivamente por `authId`, sem substituir essa identidade por uma busca pelo email. Para chamadas legadas internas sem `sub`, mantém-se a busca por email.
- O cargo, identificador interno e nome usados pela API vêm do perfil do banco e não podem ser sobrescritos por atributos homônimos do JWT. Usuários sem perfil não recebem cargo nem identificador interno.
- Vínculos de propriedades usados em decisões de autorização são consultados novamente, para que a remoção de acesso não dependa da expiração de um cache.
- Respostas HTTP de dados privados não devem usar cache compartilhado pela URL antes de validar o acesso ao recurso. O cache do catálogo global de raças permanece separado dessa regra.
- Listagens gerais de ciclos de lactação e ordenhas retornam somente dados das propriedades vinculadas ao usuário, inclusive na contagem da paginação.
- A operação de normalização global de doenças não está disponível por HTTP, pois não há um papel de administrador global validado para autorizá-la.
- O cliente Supabase Auth comum é criado por operação, sem persistência ou renovação automática de sessão no servidor; a credencial administrativa permanece em cliente separado.

**Limite da auditoria:** não há garantia geral de isolamento. Na inspeção anterior, rotas de dados sanitários acessavam dados sem validação de propriedade; essas rotas foram corrigidas conforme a seção seguinte, com ressalvas para operações concorrentes. A conexão PostgreSQL atual usa papel privilegiado com `BYPASSRLS`, portanto a autorização da API é a fronteira efetiva de isolamento.

### Dados sanitários e medicações: acesso por propriedade

- Operações de leitura, criação, alteração, exclusão lógica e restauração exigem usuário vinculado à propriedade correspondente. As listagens gerais e de removidos filtram por todas as propriedades acessíveis; a paginação e sua contagem usam o mesmo filtro.
- No dado sanitário, a propriedade é determinada pelo animal. Uma medicação associada deve pertencer à mesma propriedade; o usuário deve ter acesso ao animal de origem e ao de destino em uma troca. Criação e atualização não aceitam animal removido nem associação a medicação removida ou de outra propriedade.
- Uma medicação pode mudar de propriedade somente quando o usuário tem acesso às duas e não há registros sanitários vinculados, inclusive removidos. Não é permitido desvincular o animal ou medicação de um registro sanitário nem retirar a propriedade de uma medicação por `null`.
- Registros sanitários legados que vinculam animal e medicação de propriedades diferentes não são retornados pelas consultas auditadas até a correção administrativa dos dados. A migração global de normalização permanece bloqueada pela API.
- Os testes incluem usuários com propriedades diferentes e PostgreSQL isolado com dados ativos, removidos e vínculo inconsistente. As verificações de autorização e as gravações ainda não formam uma única transação com bloqueios: alterações concorrentes de vínculos exigem tratamento adicional antes de se afirmar isolamento atômico. Outros domínios não foram integralmente auditados nesta alteração.
