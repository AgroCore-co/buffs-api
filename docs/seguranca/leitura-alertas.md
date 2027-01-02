# Leitura de alertas por conta

A migração `0028` registra a leitura de cada alerta pela conta autenticada. `PATCH /alertas/:id/visto?status=true` marca o alerta como visto e `status=false` volta a mostrá-lo como pendente para essa conta. As listagens, o detalhe e o filtro `incluirVistos` usam o mesmo estado. Na criação manual, `visto=true` marca o alerta como visto para a conta que o criou.

A mesma conta vê a marcação em outras sessões. O RLS exige a identidade da conta, uma organização selecionada e acesso ao alerta pela propriedade. A combinação de alerta e conta tem uma única linha. Repetir a marcação atual conserva o horário da leitura.

`GET /sync/alertas` inclui uma mudança de leitura no delta `updated_at` da conta que a fez, inclusive ao desmarcar o alerta. `GET /sync/:idPropriedade/alertas` também retorna o estado e o horário efetivo da conta. As duas rotas preservam os marcadores de exclusão dos alertas.

Os valores legados de `alertas.visto` não identificam uma conta. A migração preserva esses valores para a deduplicação existente, e cada alerta começa sem leitura pessoal registrada. As novas marcações deixam intacto o estado compartilhado usado pelos jobs.
