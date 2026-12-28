export enum Cargo {
  PROPRIETARIO = 'PROPRIETARIO',
  GERENTE = 'GERENTE',
  FUNCIONARIO = 'FUNCIONARIO',
  VETERINARIO = 'VETERINARIO',
}

export const CARGOS_FUNCIONARIO = [Cargo.GERENTE, Cargo.FUNCIONARIO, Cargo.VETERINARIO] as const;
export type CargoFuncionario = (typeof CARGOS_FUNCIONARIO)[number];

export function ehCargoFuncionario(cargo: unknown): cargo is CargoFuncionario {
  return CARGOS_FUNCIONARIO.some(permitido => permitido === cargo);
}

export const CARGOS_ADMINISTRACAO = [Cargo.PROPRIETARIO, Cargo.GERENTE] as const;

export function podeAdministrarCargo(solicitante: Cargo | undefined, cargo: CargoFuncionario): boolean {
  return solicitante === Cargo.PROPRIETARIO || (solicitante === Cargo.GERENTE && cargo !== Cargo.GERENTE);
}
