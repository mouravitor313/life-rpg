/** Mesmo teto da tabela: R$ 99.999.999,99. Bem abaixo do limite de inteiro exato do JavaScript. */
export const MAX_CENTS = 9_999_999_999

/**
 * Texto digitado → centavos inteiros. A conta usa só os dígitos, sem passar por fração:
 * em ponto flutuante, 1,005 × 100 ou 0,1 + 0,2 já saem errados.
 *
 * Aceita "12,5", "12.50", "1.234,56" e "R$ 80". Ponto seguido de três dígitos é milhar.
 */
export function parseAmount(text: string): number {
  const clean = text.replace(/R\$|\s/gi, '')
  if (clean === '') throw new Error('Informe o valor.')
  const [, whole, fraction = ''] =
    /^([1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d{1,2}))?$/.exec(clean) ?? /^(\d+)(?:[.,](\d{1,2}))?$/.exec(clean) ?? []
  if (whole === undefined) throw new Error('Use um valor como 12,50.')
  const cents = Number(whole.replaceAll('.', '') + fraction.padEnd(2, '0'))
  if (cents === 0) throw new Error('O valor precisa ser maior que zero.')
  if (cents > MAX_CENTS) throw new Error('O valor pode ir até R$ 99.999.999,99.')
  return cents
}

/** 123456 → "1234,56", do jeito que `parseAmount` lê de volta. */
export function amountText(cents: number): string {
  const digits = String(cents).padStart(3, '0')
  return `${digits.slice(0, -2)},${digits.slice(-2)}`
}

/** 123456 → "R$ 1.234,56". */
export const formatCents = (cents: number) => `R$ ${amountText(cents).replace(/\B(?=(\d{3})+,)/g, '.')}`
