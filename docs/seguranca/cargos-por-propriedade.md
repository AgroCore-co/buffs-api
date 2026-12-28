# Cargos e desligamento por propriedade

A permissão em cada fazenda deriva de `propriedade.id_dono` para o proprietário e de `usuariopropriedade.cargo` para os demais vínculos ativos. O campo `usuario.cargo` continua disponível no perfil por compatibilidade. A API usa esse campo para identificar contas de proprietário nas etapas de criação de endereço e propriedade. Para as permissões de uma fazenda, consulte `cargos_por_propriedade` em `GET /usuarios/me`.

| Operação | Permissão na propriedade |
|---|---|
| Listar funcionários | Proprietário ou gerente |
| Cadastrar, alterar cargo ou desligar funcionário ou veterinário | Proprietário ou gerente |
| Cadastrar, promover, rebaixar ou desligar gerente | Proprietário |
| Alterar dados pessoais do perfil | Titular da conta |

## Contrato HTTP

- `POST /auth/signup-funcionario` exige `idPropriedade` no corpo. Cria uma conta nova e um vínculo. Se enviar `idEndereco`, deve ser o endereço ativo da propriedade.
- `PATCH /usuarios/:id/cargo` exige `idPropriedade` e `cargo` no corpo. A mudança vale para aquele vínculo.
- `DELETE /usuarios/funcionarios/:idUsuario/propriedade/:idPropriedade` encerra o vínculo indicado e preserva a conta. O atalho `DELETE /usuarios/:id?idPropriedade=<uuid>` segue a mesma regra. Sem a propriedade, retorna 400.
- `PATCH /usuarios/:id` é para edição do próprio perfil. Os cargos são alterados pela rota de vínculo.

## Migração

Aplique [0004_cargos-por-propriedade.sql](../../drizzle/0004_cargos-por-propriedade.sql) antes de iniciar a nova versão da API. Coordene a atualização do backend e do banco, pois a versão anterior não informa cargo ao inserir vínculos. A migração usa o cargo global existente como ponto de partida para cada vínculo. Quando o perfil global é proprietário, o vínculo em uma fazenda de outro dono recebe `FUNCIONARIO`. A titularidade continua sendo determinada pelo dono cadastrado na propriedade. Os novos cargos são gravados no vínculo e podem variar entre fazendas.

A gravação do perfil e do vínculo ocorre em uma transação. Uma falha local após criação de identidade no Supabase Auth aciona a remoção compensatória. Se o provedor estiver indisponível nessa etapa, a falha é registrada com o identificador da identidade para conciliação.
