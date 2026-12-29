# Organizações e escopo de acesso

- `GET /organizacoes` lista as organizações da conta autenticada. `POST /organizacoes` permite a uma conta de proprietário criar uma organização e se tornar administradora.
- Nas rotas operacionais, `X-Organizacao-Id` seleciona uma organização vinculada à conta. Com um único vínculo, a seleção é automática. Contas com mais de um vínculo precisam enviar o cabeçalho. Nas rotas de descoberta de organizações, perfil próprio e sessão, a seleção é dispensada.
- O cargo de organização controla sua administração. O acesso às operações de cada fazenda continua baseado na propriedade e no cargo local. A primeira propriedade de uma conta sem organização cria o vínculo administrativo na mesma transação.
- `GET /organizacoes/membros` e `DELETE /organizacoes/membros/:idUsuario` exigem administração da organização selecionada. O desligamento de um membro remove seus vínculos com as fazendas daquela organização. A identidade da conta e os vínculos nas demais organizações são preservados.
- O cadastro de funcionário cria o vínculo com a organização e com sua propriedade. O titular ou gerente autorizado pode vincular um membro da mesma organização a uma fazenda em `POST /usuarios/funcionarios/:idUsuario/propriedade/:idPropriedade`, enviando o `cargo` da fazenda no corpo. Gerentes podem atribuir cargos de funcionário e veterinário.
- A seleção e a autorização por organização ocorrem no NestJS. O PostgreSQL mantém o RLS por papel da API e verifica, por chaves estrangeiras compostas, a consistência entre organização, proprietário, membros e fazendas. Transferências de fazendas entre organizações são rejeitadas pelo banco.

## Migração 0008

Aplique `drizzle/0008_organizacoes-e-vinculos.sql` com o papel de migrações, após a `0007`. Coordene com a publicação da versão do backend que já grava os vínculos obrigatórios. Cada dono recebe uma organização para suas fazendas e os cargos locais existentes são preservados. Fazendas sem dono são agrupadas individualmente, com os vínculos legados que já existiam.

O endereço de uma nova propriedade deve ter sido cadastrado pela conta que o utiliza ou já estar vinculado à organização selecionada. Endereços legados sem vínculo precisam ser cadastrados novamente antes do uso.
