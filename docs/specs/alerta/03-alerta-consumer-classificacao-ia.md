# Alertas — processamento síncrono

A criação de alertas persiste a prioridade informada pelo produtor. Quando ausente, usa `MEDIA`. As regras de produção e manejo que calculam prioridades específicas continuam em seus serviços. As verificações agendadas e a verificação manual continuam criando alertas com a lógica existente de deduplicação.

A listagem e o estado de visualização são as notificações disponíveis no sistema. A criação não publica eventos RabbitMQ e não utiliza Gemini ou classificação por texto. O campo legado `texto_ocorrencia_clinica` continua aceito por compatibilidade, mas não determina a prioridade nem é persistido.

Alertas já existentes não são reclassificados. Mensagens antigas na fila não são processadas pelo novo código; o tratamento operacional dessa fila deve ser decidido antes de removê-la.
