import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    logger: process.env.NODE_ENV === 'production' ? ['error', 'warn'] : ['log', 'debug', 'error', 'verbose', 'warn'],
  });

  app.use(
    helmet({
      crossOriginEmbedderPolicy: false,
    }),
  );

  const swaggerDescription = `
# BUFFS API - Guia Operacional (alinhado ao SDD)

API para gestao rural multi-tenant com foco em propriedade, rebanho, reproducao, saude, producao, alertas e ingestao de dados.

Este Swagger foi reorganizado com base em \`docs/specs\` para facilitar onboarding tecnico e uso diario pelo time.

---

## Fonte oficial das regras de negocio

- \`docs/specs/README.md\`

- \`docs/specs/auth\`

- \`docs/specs/usuario\`

- \`docs/specs/gestao-propriedade\`

- \`docs/specs/rebanho\`

- \`docs/specs/reproducao\`

- \`docs/specs/saude-zootecnia\`

- \`docs/specs/alimentacao\`

- \`docs/specs/producao\`

- \`docs/specs/alerta\`

- \`docs/specs/data-ingestion\`

- \`docs/specs/dashboard\`

---

## Inicio rapido para um novo tenant

1. \`POST /auth/signup-proprietario\` para criar conta.

2. \`POST /auth/signin\` para obter \`access_token\`.

3. \`POST /enderecos\` para cadastrar endereco base.

4. \`POST /propriedades\` para criar a propriedade.

5. \`POST /auth/signup-funcionario\` para criar equipe (quando aplicavel).

Todos os endpoints protegidos exigem header:

\`\`\`
Authorization: Bearer <access_token>
\`\`\`

---

## Regras transversais da API

- Autenticacao e sessao: \`/auth/signin\`, \`/auth/refresh\`, \`/auth/signout\`.

- Autorizacao por cargo: PROPRIETARIO, GERENTE, FUNCIONARIO e VETERINARIO.

- Escopo operacional por organização e propriedade. Use \`GET /organizacoes\` para consultar seus vínculos. Quando houver mais de um, informe \`X-Organizacao-Id\` nas rotas operacionais.

- Validacao global com \`ValidationPipe\` (whitelist, forbidNonWhitelisted, transform).

- Padrao de soft delete em varios subdominios com endpoint de restore quando suportado.

- Alertas registrados com prioridades definidas por regras de código.

---

## Fluxos funcionais principais

### Propriedade e acesso
- \`/enderecos\`, \`/propriedades\`, \`/lotes\` para estrutura da fazenda.

- \`/usuarios\` e \`/usuarios/funcionarios\` para perfil, cargo e vinculos.

### Rebanho
- \`/bufalos\`, \`/grupos\`, \`/racas\`, \`/mov-lote\`.

- Regras relevantes: maturidade automatica, genealogia e categoria ABCB.

### Reproducao e genetica
- \`/cobertura\`, \`/material-genetico\`, \`/reproducao/genealogia\`, \`/reproducao/simulacao\`.

- Regras relevantes: validacoes zootecnicas por tecnica, recomendacao de femeas (IAR) e machos (IVR), simulacao assistida por IA.

### Saude e zootecnia
- \`/dados-sanitarios\`, \`/dados-zootecnicos\`, \`/medicamentos\`, \`/vacinacao\`.

- Regras relevantes: normalizacao de doenca, historico clinico e integracao com alertas clinicos.

### Alimentacao
- \`/alimentacoes-def\` e \`/alimentacao/registros\`.

- Regras relevantes: consistencia entre propriedade, grupo e definicao de alimentacao.

### Producao de leite
- \`/lactacao\` -> \`/ordenhas\` -> \`/producao-diaria\` -> \`/retiradas\`.

- \`/laticinios\` para gestao de compradores e \`/producao/previsao-ciclo/:id_bufala\` para previsão de ciclo.

### Alertas e monitoramento
- \`/alertas\` para criacao, listagem e tratamento.

- Regras relevantes: Confirmação compartilhada pela equipe da fazenda e regras de alerta implementadas no backend.

### Planilhas de búfalos
- Importação em \`POST /propriedades/:propriedadeId/data-ingestion/bufalos\` e exportação em \`GET /propriedades/:propriedadeId/data-ingestion/bufalos/export\`.
- Formato XLSX, até 50 MB por arquivo. O contador de importações é separado por propriedade.

### Dashboard
\`/dashboard\` para indicadores consolidados de rebanho, lactacao, producao e reproducao.

---

## Erros comuns e leitura rapida

- \`400\`: validacao de entrada/contrato.

- \`401\`: token ausente, invalido ou expirado.

- \`403\`: sem permissao por cargo/escopo.

- \`404\`: recurso nao encontrado.

- \`409\`: conflito de estado (quando aplicavel).

- \`422\`: regra de arquivo/negocio invalida (ex.: ingestao).

- \`429\`: limite de requisicoes excedido.

- \`500\`: erro interno nao esperado.

- \`503\`: dependencia externa indisponivel (ex.: ETL/IA).

---

## Observabilidade e saude

- Health check em \`/health\`.

- Alertas disponíveis por API HTTP e verificações agendadas.

**Stack:** NestJS + PostgreSQL + Supabase Auth + Drizzle ORM
  `;

  const config = new DocumentBuilder()
    .setTitle('🐃 BUFFS API')
    .setDescription(swaggerDescription)
    .setVersion('1.0')
    .addTag('Health', 'Status de disponibilidade da API e dependencias')
    .addTag('Autenticação', 'Cadastro, login e sessão')
    .addTag('Usuários', 'Gestao de perfil, funcionarios, cargos e vinculos')
    .addTag('Gestão de Propriedade - Endereços', 'Endereços das propriedades')
    .addTag('Gestão de Propriedade - Propriedades', 'Propriedades rurais')
    .addTag('Gestão de Propriedade - Lotes (Piquetes)', 'Lotes e piquetes')
    .addTag('Rebanho - Búfalos', 'Gestao de bufalos, filtros, genealogia e categoria ABCB')
    .addTag('Rebanho - Grupos', 'Gestao de grupos de manejo')
    .addTag('Rebanho - Raças', 'Catalogo de racas do rebanho')
    .addTag('Rebanho - Movimentação de Lotes', 'Movimentacao de grupos entre lotes')
    .addTag('Reprodução - Cobertura', 'Coberturas, status reprodutivo e parto')
    .addTag('Reprodução - Material Genético', 'Gestao de material genetico com soft delete')
    .addTag('IA - Genealogia', 'Analise genealogica e consanguinidade via IA')
    .addTag('IA - Simulação', 'Simulacao de acasalamento e compatibilidade genetica')
    .addTag('Produção - Lactação', 'Ciclos de lactação')
    .addTag('Produção - Ordenha', 'Registro de ordenhas')
    .addTag('Produção - Produção Diária', 'Consolidação diária')
    .addTag('Produção - Retirada', 'Coleta pelo laticínio')
    .addTag('Produção - Laticínios', 'Cadastro de compradores')
    .addTag('IA - Predição de Produção', 'Predicao de producao leiteira assistida por IA')
    .addTag('Saúde/Zootecnia - Dados Sanitários', 'Historico sanitario e tratamentos')
    .addTag('Saúde/Zootecnia - Dados Zootécnicos', 'Registros zootecnicos e metricas de campo')
    .addTag('Saúde/Zootecnia - Medicamentos', 'Catalogo de medicamentos por propriedade')
    .addTag('Saúde/Zootecnia - Vacinação', 'Aplicacao e historico de vacinacao')
    .addTag('Alimentação - Definições', 'Definicoes de alimentacao por propriedade')
    .addTag('Alimentação - Registros', 'Registros operacionais de alimentacao')
    .addTag('Data Ingestion', 'Importacao/exportacao ETL por propriedade e acompanhamento de jobs')
    .addTag('Alertas', 'Alertas operacionais com verificacao automatica e classificacao por IA')
    .addTag('Dashboard', 'Indicadores consolidados de propriedade')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        name: 'JWT',
        description: 'Token JWT obtido de /auth/signin',
        in: 'header',
      },
      'JWT-auth',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api', app, document);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  app.enableCors({
    origin: process.env.CORS_ORIGIN?.split(','),
    credentials: true,
  });

  // Graceful shutdown para AWS App Runner
  app.enableShutdownHooks();

  // Inicia consumer isolado e, em seguida, servidor HTTP

  const port = process.env.PORT ?? 3001;
  await app.listen(port, '0.0.0.0');

  console.log(` API rodando em: http://0.0.0.0:${port}`);
  console.log(` Documentação Swagger: http://localhost:${port}/api`);
  console.log(` Ambiente: ${process.env.NODE_ENV ?? 'development'}`);
}
bootstrap().catch((error) => {
  console.error('Erro ao iniciar a aplicação', error);
  process.exit(1);
});
