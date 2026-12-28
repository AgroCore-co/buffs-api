import { ConflictException } from '@nestjs/common';

export class BrincoEmUsoException extends ConflictException {
  constructor() {
    super('Já existe um búfalo com este brinco na propriedade.');
  }
}
