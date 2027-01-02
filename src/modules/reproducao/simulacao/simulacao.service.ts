import { BadRequestException, Injectable } from '@nestjs/common';
import { IaClient } from '../../../core/ia/ia-client';
import { GenealogiaIAService } from '../genealogia/genealogia-ia.service';
import { GenealogiaService } from '../genealogia/genealogia.service';
import { EncontrarMachosCompativeisDto } from './dto/encontrar-machos-compativeis.dto';
import { SimularAcasalamentoDto } from './dto/simular-acasalamento.dto';

@Injectable()
export class SimulacaoService {
  constructor(
    private readonly ia: IaClient,
    private readonly genealogia: GenealogiaService,
    private readonly genealogiaIa: GenealogiaIAService,
  ) {}

  async preverPotencial({ idMacho, idFemea }: SimularAcasalamentoDto, user: { sub: string }) {
    const [propriedadeMacho, propriedadeFemea] = await Promise.all([
      this.genealogia.propriedadeAutorizada(idMacho, user),
      this.genealogia.propriedadeAutorizada(idFemea, user),
    ]);
    if (propriedadeMacho !== propriedadeFemea) {
      throw new BadRequestException('A simulação requer animais da mesma propriedade.');
    }

    return this.ia.consultar({
      rota: '/simular-acasalamento',
      usuario: user.sub,
      propriedade: propriedadeFemea,
      corpo: { idMacho, idFemea },
      params: { incluir_predicao_femea: true },
      validar: dados => dados.machoId === idMacho && dados.femeaId === idFemea,
    });
  }

  async encontrarMachosCompativeis({ idFemea, maxConsanguinidade }: EncontrarMachosCompativeisDto, user: { sub: string }) {
    const propriedade = await this.genealogia.propriedadeAutorizada(idFemea, user);
    return this.genealogiaIa.encontrarMachosCompativeis(idFemea, maxConsanguinidade ?? 6.25, user.sub, propriedade);
  }
}
