import { AsyncLocalStorage } from 'node:async_hooks';
import { SetMetadata } from '@nestjs/common';

export interface ContextoOrganizacao {
  idOrganizacao: string | null;
  idUsuario: string;
}

export const contextoOrganizacao = new AsyncLocalStorage<ContextoOrganizacao>();
export const FORA_DO_ESCOPO_ORGANIZACAO = Symbol('fora-do-escopo-organizacao');
export const ForaDoEscopoOrganizacao = () => SetMetadata(FORA_DO_ESCOPO_ORGANIZACAO, true);
