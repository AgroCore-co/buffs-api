import { BadGatewayException, BadRequestException, Injectable } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { IaClient } from '../../../core/ia/ia-client';
import { GenealogiaIAService } from '../genealogia/genealogia-ia.service';
import { GenealogiaService } from '../genealogia/genealogia.service';
import { GenealogiaRepositoryDrizzle } from '../genealogia/repositories';
import { EncontrarMachosCompativeisDto } from './dto/encontrar-machos-compativeis.dto';
import { SimularAcasalamentoDto } from './dto/simular-acasalamento.dto';

function registro(valor: unknown): valor is Record<string, unknown> {
  return !!valor && typeof valor === 'object' && !Array.isArray(valor);
}

function animaisDaSimulacao(resposta: Record<string, unknown>): string[] {
  const { potencialCria, producaoFamilia } = resposta;
  const invalida = () => new BadGatewayException('Resposta familiar inválida do serviço de IA.');
  if (!registro(potencialCria) || !Array.isArray(potencialCria.grupos) || !registro(producaoFamilia)) throw invalida();

  const ids = new Set<string>();
  const coletar = (grupo: unknown, aceitaAnonimo: boolean) => {
    if (!registro(grupo) || !Array.isArray(grupo.animais)) throw invalida();
    for (const animal of grupo.animais) {
      if (!registro(animal)) throw invalida();
      if (aceitaAnonimo && animal.id === null && animal.nome === null) continue;
      if (typeof animal.id !== 'string' || !isUUID(animal.id)) throw invalida();
      ids.add(animal.id.toLowerCase());
    }
  };

  for (const grupo of potencialCria.grupos) coletar(grupo, true);
  for (const chave of ['mae', 'filhasTouro', 'fazenda']) {
    const grupo = producaoFamilia[chave];
    if (grupo !== null) coletar(grupo, false);
  }
  return [...ids];
}

@Injectable()
export class SimulacaoService {
  constructor(
    private readonly ia: IaClient,
    private readonly genealogia: GenealogiaService,
    private readonly genealogiaIa: GenealogiaIAService,
    private readonly repositorio: GenealogiaRepositoryDrizzle,
  ) {}

  async preverPotencial(dto: SimularAcasalamentoDto, user: { sub: string }) {
    const idMacho = dto.idMacho.toLowerCase();
    const idFemea = dto.idFemea.toLowerCase();
    const [propriedadeMacho, propriedadeFemea] = await Promise.all([
      this.genealogia.propriedadeAutorizada(idMacho, user),
      this.genealogia.propriedadeAutorizada(idFemea, user),
    ]);
    if (propriedadeMacho !== propriedadeFemea) {
      throw new BadRequestException('A simulação requer animais da mesma propriedade.');
    }

    const dados = await this.ia.consultar<Record<string, unknown>>({
      rota: '/simular-acasalamento',
      usuario: user.sub,
      propriedade: propriedadeFemea,
      corpo: { idMacho, idFemea },
      validar: dados => dados.machoId === idMacho && dados.femeaId === idFemea,
    });

    const ids = [...new Set([idMacho, idFemea, ...animaisDaSimulacao(dados)])];
    const visiveis = await this.repositorio.findBufalosByIds(ids, propriedadeFemea, 'visiveis');
    // Uma resposta fora do escopo pode ter agregado as mesmas linhas em totais e médias.
    if (ids.some(id => !visiveis.has(id))) {
      throw new BadGatewayException('A simulação retornou dados fora da propriedade autorizada.');
    }
    return dados;
  }

  encontrarMachosCompativeis({ idFemea, maxConsanguinidade }: EncontrarMachosCompativeisDto, user: { sub: string }) {
    return this.genealogiaIa.encontrarMachosCompativeis(idFemea, maxConsanguinidade, user);
  }
}
