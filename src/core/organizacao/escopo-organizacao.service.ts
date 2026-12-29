import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { OrganizacaoRepository } from './organizacao.repository';

@Injectable()
export class EscopoOrganizacaoService {
  constructor(private readonly repository: OrganizacaoRepository) {}

  async resolver(idUsuario: string, cabecalho: string | string[] | undefined) {
    if (cabecalho !== undefined && (typeof cabecalho !== 'string' || !isUUID(cabecalho))) {
      throw new BadRequestException('X-Organizacao-Id deve conter um UUID válido.');
    }
    const organizacoes = await this.repository.listarDoUsuario(idUsuario);
    if (cabecalho !== undefined) {
      const selecionada = organizacoes.find(item => item.idOrganizacao === cabecalho.toLowerCase());
      if (!selecionada) throw new ForbiddenException('Sem vínculo com a organização informada.');
      return { idUsuario, idOrganizacao: selecionada.idOrganizacao };
    }
    if (organizacoes.length > 1) {
      throw new BadRequestException('Informe X-Organizacao-Id para selecionar a organização.');
    }
    return { idUsuario, idOrganizacao: organizacoes[0]?.idOrganizacao ?? null };
  }
}
