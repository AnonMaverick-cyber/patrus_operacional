import { describe, it, expect } from 'vitest';
import { normalizePlate, validatePlate, dispatchSchema, parse } from './validation';
import { validatePassword } from './auth';
describe('Validações operacionais', () => {
  it('normaliza placas brasileiras e rejeita identificações inválidas', () => {
    expect(normalizePlate(' abc-1d23 ')).toBe('ABC1D23');
    expect(validatePlate('abc-1234')).toBe('ABC1234');
    expect(() => validatePlate('1234567')).toThrow('Placa inválida');
  });
  it('impede quantidades fracionadas na origem', () => {
    expect(() =>
      parse(dispatchSchema, {
        driverId: '4a842a0a-9020-4bb3-9e1c-2496e234ebd6',
        vehicleId: '688d3d92-99c1-4d1c-a8a8-2efad57341aa',
        date: new Date(),
        dueDate: new Date(),
        checker: 'Teste',
        items: [{ palletTypeId: '675727ee-96ef-4d64-b900-644d048e3c7a', quantity: 1.5 }],
      }),
    ).toThrow();
  });
  it('valida a política de senha pessoal sem registrar seu conteúdo', () => {
    expect(() => validatePassword('curta')).toThrow();
    expect(() => validatePassword('S0menteLetras123')).toThrow();
    expect(() => validatePassword('Senha!Forte12345')).not.toThrow();
  });
});
