# Integração local de produção, alertas e genealogia

Plano para [#62](https://github.com/AgroCore-co/buffs-api/issues/62) e [#63](https://github.com/AgroCore-co/buffs-api/issues/63). Bases inspecionadas em buffs-api `51ff750` e buffs-ia `fbfb7e7`. Apenas backend local, sem fila, backup ou publicação. Cada bloco termina com regressões e commit semântico em PT-BR no repositório alterado.

## Decisões e lacunas

- A API continua responsável por autorização, criação, prioridade, texto e recorrência. A IA fornece medidas e previsões. Nenhuma classificação genérica de alertas por IA.
- Em `buffs_ia/main.py` e `banco.py`, a IA usa a chave de serviço do Supabase e verifica dono ou funcionário. Não recebe a organização ativa. Em `rebanho.py`, lê tabelas inteiras e guarda uma fotografia global por cinco minutos. A autorização local da API com RLS não se propaga automaticamente. Isso exige testar especialmente contas com acesso a duas organizações. Ainda não foi demonstrado vazamento por HTTP.
- Em `alerta.service.ts`, a regra genérica reaproveita um alerta pendente. Desde a migração 0028, a leitura pessoal não altera o marcador compartilhado. O risco atual inclui suprimir uma nova queda depois de 15 dias. Em `alerta-producao.service.ts`, o contador cresce mesmo quando o serviço devolve um registro existente.
- A IA usa 3 dias recentes e 45 anteriores, curva do ciclo e comparação com o rebanho (`queda.py`). O cálculo local sugerido usa 7 e 30 dias. Compartilham a regra das duas medidas, mas podem produzir resultados diferentes. Registrar a origem da decisão nas métricas.
- Genealogia e simulação implementam separadamente a consulta de machos. A IA considera todas as fazendas acessíveis à pessoa. A API já restringe os compatíveis à propriedade da fêmea. Preservar essa restrição nas duas listas e nas duas rotas.
- O Compose condiciona a inicialização da API à saúde da IA. A rota de saúde da IA não verifica o banco. Testar indisponibilidade tanto na partida quanto durante o uso.

## Sequência de entrega

### 1. Contratos e isolamento antes das novas chamadas

1. Montar dados fictícios com duas organizações, duas propriedades na primeira, uma na segunda, uma conta comum às duas e outra restrita. Usar PostgreSQL local com `buffs_api` e a aplicação FastAPI real com adaptador de leitura local sobre os mesmos dados. Testar também o adaptador PostgREST com transporte simulado, incluindo paginação. Impedir conexões ao Supabase real durante os testes.
2. Criar cliente HTTP comum para previsão, níveis, quedas e reprodução. Centralizar URL, chave apenas em execução, prazo, cancelamento, validação de respostas e erros sanitizados. Usar somente o `sub` autenticado em chamadas interativas. Não registrar cabeçalhos, payload clínico nem credenciais. Falhas de autorização local encerram a operação antes da chamada.
3. Derivar organização e propriedade do contexto autorizado. Restringir a leitura da IA ao escopo validado, incluindo agregações e parentescos. Proposta para a IA local: receber o escopo interno da API, conferir vínculo ativo e propriedade ativa, filtrar na origem e separar o cache por organização e propriedade. Preservar ancestrais históricos necessários sem expor nomes ou dados externos. Comparar resultados com amostras conhecidas antes de mudar a população de referência dos modelos. Documentar qualquer uso de agregados externos e bloquear o compartilhamento entre organizações por padrão.
4. Revalidar autorização a cada requisição, inclusive com cache quente. Testar revogação, saída, troca de titular, remoção e restauração, mesmo token e troca de organização. Rejeitar resposta de outro animal, ciclo ou propriedade. Testar chave inválida e ausência de usuário. Verificar se as consultas de perfil sob RLS permitem obter a identidade do titular no job. Se necessário, criar migração com função restrita ao contexto da propriedade do job, retornando só o `auth_id` do titular ativo. Auditar privilégios e negar chamadas fora do contexto.

**Critério de avanço.** Demonstrar que os dados de B não aparecem nem alteram indevidamente as respostas de A, mesmo quando a conta pertence às duas. Não usar chave privilegiada na API para contornar RLS.

### 2. Quedas de produção e leitura pessoal (#62, prioridade principal)

- Unificar o job das 4h e a verificação manual no mesmo fluxo por propriedade. Preservar a autorização do solicitante manual. No job, buscar o titular atual e chamar `GET /quedas/{id_propriedade}` uma vez por fazenda. Evitar transação de escrita durante o HTTP. Revalidar titular, propriedade, fêmea ativa e ciclo aberto antes de gravar. Descartar resposta obsoleta após transferência.
- Lista vazia válida encerra a análise. Sem titular, timeout, conexão indisponível ou 5xx usam cálculo local no escopo autorizado. Diante de 401/403, divergência de identidade ou contrato inválido, descartar a resposta, sinalizar falha e continuar as demais propriedades. Não converter falha do banco em sucesso com zero alertas.
- No cálculo local, consultar os 37 dias completos anteriores, por ciclo e animal, sem excluídos, sem hoje e sem futuro. Usar limites explícitos em UTC para acompanhar `nivel.py` e conferir a virada do dia no horário do cron. Não cortar a string de um timestamp com fuso arbitrário. Exigir 3 dias com registros nos últimos 7 e 10 nos 30 anteriores. Ignorar quantidades inválidas, preservar zero válido e exigir base positiva. Tomar a menor redução entre litros por dia registrado e litros por ordenha. Aplicar o mínimo local atual de 20%. Testar o limite antes do arredondamento.
- Manter `QUEDA_PRODUCAO`, médias em L/dia e data da medição no texto. Sugerir observar o animal, mencionar possível secagem e doença já registrada com data quando houver, sem atribuir causa. Prioridade ALTA a partir de 40%, MEDIA nos demais casos e na possível secagem.
- Criar operação específica transacional com bloqueio por propriedade, animal e tipo, consulta da última emissão e inserção apenas se elegível. Contar somente inserções. Proposta: usar instante de criação, liberar após 15 dias completos e incluir alertas removidos na janela para evitar reaparecimento imediato. Confirmar visibilidade dos removidos sob RLS. Avaliar índice por propriedade, animal e criação com plano de execução. O índice parcial de pendentes de 0016 não cobre todos os estados. Preservar `alertaleitura`, sincronização e demais recorrências.
- Regressões com relógio fixo: 8 → 5+5 e 5+5 → 5 não alertam. 5+5 → 2,5+2,5 e 8 → 2+2 indicam 50%. Cobrir poucos dias, troca de ciclo, resposta repetida, IA seguida de cálculo local, dois disparos concorrentes, rollback, leitura e desleitura em dois aparelhos, outra conta, instante anterior e exato dos 15 dias. Conferir uma inserção e uma contagem.

### 3. Previsão e níveis (#63)

- Adicionar `GET /producao/previsao-ciclo/:id_bufala`. Autorizar antes da consulta, conferir identidade e repassar integralmente o JSON válido, inclusive campos adicionais e nulos. Testar 200 com secagem, prenhez e quedaBrusca, 403 sem acesso, 404 ausente, 422 macho e 503 indisponível. Não transformar acesso negado em ausência de dados.
- Consultar `/niveis-producao/{id_propriedade}` uma vez por requisição, com limite inicial de 8 s. Indexar por ciclo e validar búfala. Em ordenha, retornar `classificacao`, `nivel_provisorio`, `motivo_sem_nivel`. No resumo, retornar `nivel_ciclo_atual` e somente a entrada de `referenciaExterna` da búfala em `referencia_externa`, inclusive se vier de ciclo encerrado. Documentar tipos e nulabilidade no OpenAPI.
- Passar usuário pelo controller do dashboard e por `syncDashboardLactacao`. Atualizar ordenação estável para Ótima, Boa, Mediana, Fraca e nulos por último. Testar histórico anual, múltiplos ciclos, ciclo recente, ausência de referência e mudança de nível sem nova ordenha. Conferir atualização no sync e recuperação após falha, sem persistir resposta degradada em cache.
- Na indisponibilidade, manter listas, totais e dashboard disponíveis com nível nulo. Distinguir indisponibilidade de ciclo sem nível nas métricas. Medir latência com cache frio e quente, consultas e chamadas HTTP por propriedade.

### 4. Reprodução (#62 e #63)

- Compartilhar o serviço de machos entre genealogia e simulação. Validar a fêmea retornada e enriquecer a união dos IDs em uma consulta local restrita à propriedade, excluindo inelegíveis. Recalcular totais após filtrar. Preservar o score dos compatíveis.
- Repassar `paisConhecidosFemea` e `paisConhecidos` de 0 a 2. Em `machosEvitar`, incluir idBufalo, nome, parentesco, paisConhecidos, consanguinidadeEstimada de consanguinidadeProle e riscoGenetico em maiúsculas de riscoConsanguinidade. Testar pai-filha, meio-irmãos, árvore desconhecida, limite informado, duplicatas e IDs de fora nas duas listas. Zero pais conhecidos não comprova ausência de parentesco.
- Remover `incluir_predicao_femea`. Conferir os novos grupos e animais de `potencialCria` e `producaoFamilia` na simulação, inclusive agregados, antes de repassar ao consumidor.

### 5. Compatibilidade, retirada e validação final

- A nova IA já não oferece `/predicao-individual`. Manter o POST antigo apontando para ela não preserva compatibilidade. Preparar em commit de quebra separado a remoção de `predicao-producao`, imports, DTOs e referências obsoletas. Verificar que o POST antigo retorna 404 e a previsão nova funciona. Registrar a dependência do consumidor descrita na #63 antes de qualquer adoção conjunta. Não editar o consumidor nem encerrar a #54 neste plano.
- No Compose, remover args de build do Supabase, MODEL_FILE, MODEL_INFO_FILE e ia_models. Manter somente variáveis necessárias em execução por serviço e permitir iniciar a API com IA fora do ar. Validar a configuração local sem imprimir segredos.
- Executar build, testes Jest dos módulos e `npm run test:multitenancy` com auditoria RLS, mais pytest na IA e testes HTTP entre os dois serviços. Injetar lentidão, falha parcial e resposta cruzada. Medir duração total do job sequencial em várias propriedades com IA indisponível. Se o tempo crescer pelo timeout por fazenda, limitar tentativas por execução em falhas de transporte compartilhadas.
- Registrar resultados, tempos e contagens de criados, suprimidos, rejeitados e cálculos locais. Validar retorno ao cálculo local com IA desligada sem mudar leitura pessoal. A aprovação de cada issue depende dos seus testes HTTP e dos testes de isolamento compartilhados.

## Validação local do bloco 1

O cliente central envia `x-internal-key`, o `sub` em `x-user-id` e os UUIDs em `x-organizacao-id` e `x-propriedade-id`. O PostgreSQL filtra a consulta da propriedade no contexto da requisição. O FastAPI verifica os vínculos atuais antes de acessar o cache e consulta apenas os dados da propriedade. As duas versões precisam usar o mesmo contrato local.

Passaram o build, 35 regressões Jest da integração e dos módulos relacionados, 38 regressões com o papel restrito do PostgreSQL e a auditoria de RLS, além de 199 testes Python. Um ensaio HTTP em loopback confirmou o contrato do cliente HTTP real do NestJS com o FastAPI, a troca de organização e a revogação com cache preenchido. O ensaio HTTP usou dados fictícios em memória. A validação de RLS usou o PostgreSQL descartável em uma suíte separada.

## Implementação local do bloco 2

O job das 4h consulta `/quedas` com a identidade do titular ativo. A verificação manual usa a conta autenticada. A migração `0029` permite obter a identidade do titular apenas no contexto do job da própria propriedade. A API confere novamente a titularidade, a propriedade, a fêmea e o ciclo antes de gravar uma sugestão da IA.

Quando a IA está indisponível ou o job não encontra titular, a API compara os 7 dias completos mais recentes com os 30 anteriores em UTC. Exige pelo menos 3 e 10 dias válidos, respectivamente. Usa a menor redução entre litros por dia registrado e litros por ordenha e aplica o limite de 20%. Uma resposta válida com lista vazia encerra a verificação. Recusa da IA e resposta inválida ficam registradas como falhas da verificação.

A primeira emissão abre uma janela de 360 horas por propriedade e animal, incluindo alertas removidos. Registros legados sem data de criação usam a data do alerta. A verificação programada e a manual compartilham a mesma transação de deduplicação. A leitura pessoal continua armazenada separadamente e a verificação contabiliza apenas novas inserções.

## Implementação local do bloco 3

A rota `GET /producao/previsao-ciclo/:id_bufala` consulta a IA depois de verificar a búfala no escopo da API. A API confere o animal e o ciclo retornados e mantém campos adicionais no JSON. A rota retorna 404 para animais ausentes ou ocultos pelo RLS, 422 para machos visíveis e repassa recusas 403 da IA. Indisponibilidade retorna 503.

Ordenha, resumo e métricas de lactação consultam os níveis uma vez por requisição e combinam o resultado pelo ID do ciclo e da búfala. A referência externa do resumo pertence à búfala consultada e a um ciclo encerrado visível no banco. O dashboard e sua sincronização ordenam os níveis de Ótima a Fraca e exibem primeiro os ciclos classificados. Com a IA indisponível, as consultas operacionais conservam os totais e apresentam campos de nível nulos. A API limita a consulta a oito segundos e busca os níveis novamente na chamada seguinte.

## Implementação local do bloco 4

As rotas de genealogia e simulação compartilham a autorização e a consulta de machos por fêmea. A API consulta os nomes das duas listas de uma vez e só inclui machos ativos da propriedade. A resposta inclui `paisConhecidosFemea`, `paisConhecidos` e `machosEvitar` com parentesco. Zero pais conhecidos significa genealogia incompleta. Quando um candidato aparece nas duas listas, prevalece a indicação de evitar.

A simulação usa a propriedade comum dos animais e deixa de enviar `incluir_predicao_femea`. Os dados familiares continuam sendo calculados pela IA a partir dos dados daquela propriedade. Antes de devolver o resultado, a API confere os identificadores dos animais nos grupos e na produção familiar. Uma referência fora do escopo invalida a resposta inteira, pois as médias também poderiam incluir o registro indevido.

## Implementação local do bloco 5

A rota `POST /producao/predicao` foi retirada da API. Consumidores da rota antiga precisam migrar para `GET /producao/previsao-ciclo/:id_bufala`. A mudança é incompatível com o contrato anterior.

O Compose passa `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` e `IA_INTERNAL_KEY` ao FastAPI em execução. A API pode iniciar enquanto a IA está desligada. A verificação de saúde da IA consulta `/health`.

### Repetir o teste de integração

Com `buffs-ia` na pasta irmã, Docker local em execução e as dependências Python instaladas em um ambiente virtual, rode na raiz da API.

```bash
BUFFS_IA_PYTHON="$PWD/../buffs-ia/.venv/bin/python" npm run test:multitenancy
```

Use um caminho absoluto para o executável Python se o ambiente estiver fora da pasta irmã. Se a pasta da IA estiver em outro local, forneça seu caminho em `BUFFS_IA_DIR`. O teste usa PostgREST v12.2.3 e PostgreSQL 17 descartáveis, FastAPI em loopback, o papel restrito `buffs_api` e dados fictícios no mesmo banco. Um gateway local reproduz o prefixo `/rest/v1` do Supabase. A suíte confere o contrato das rotas, o isolamento, a deduplicação e o funcionamento da API com a IA desligada.
