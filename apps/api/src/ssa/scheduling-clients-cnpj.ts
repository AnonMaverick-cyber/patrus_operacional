/** Forma canônica usada pelo cadastro e pela busca exata na fila. */
export function normalizeSchedulingCnpj(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!/^(?:[A-Za-z0-9]{12}[0-9]{2}|[A-Za-z0-9]{2}\.[A-Za-z0-9]{3}\.[A-Za-z0-9]{3}\/[A-Za-z0-9]{4}-[0-9]{2})$/.test(raw)) return null;
  const key = raw.replace(/[./-]/g, '').toUpperCase();
  if (/^(\d)\1{13}$/.test(key)) return null;
  // Receita Federal: valor do caractere = ASCII - 48, inclusive para as letras.
  for (const length of [12, 13]) {
    let sum = 0;
    for (let i = 0; i < length; i++) {
      sum += (key.charCodeAt(i) - 48) * (2 + (length - 1 - i) % 8);
    }
    const digit = sum % 11 < 2 ? 0 : 11 - sum % 11;
    if (key[length] !== String(digit)) return null;
  }
  return key;
}
