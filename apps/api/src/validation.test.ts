import { describe, it, expect } from 'vitest';
import { normalizePlate, validatePlate } from './validation';
import { validatePassword } from './auth';
describe('Validações operacionais', () => {
  it('normaliza placas brasileiras e rejeita identificações inválidas', () => {
    expect(normalizePlate(' abc-1d23 ')).toBe('ABC1D23');
    expect(validatePlate('abc-1234')).toBe('ABC1234');
    expect(() => validatePlate('1234567')).toThrow('Placa inválida');
  });
  it('valida a política de senha pessoal sem registrar seu conteúdo', () => {
    expect(() => validatePassword('curta')).toThrow();
    expect(() => validatePassword('S0menteLetras123')).toThrow();
    expect(() => validatePassword('Senha!Forte12345')).not.toThrow();
  });
});
