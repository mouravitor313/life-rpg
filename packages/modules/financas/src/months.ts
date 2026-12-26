/** Meses são textos AAAA-MM no fuso do app. A ordem alfabética é a do calendário. */
export const monthOf = (day: string) => day.slice(0, 7)

export function addMonths(month: string, amount: number): string {
  const [year = 0, number = 1] = month.split('-').map(Number)
  const index = year * 12 + number - 1 + amount
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`
}

const NAMES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
]

/** "2026-12" → "dezembro de 2026". */
export const monthLabel = (month: string) => `${NAMES[Number(month.slice(5)) - 1]} de ${month.slice(0, 4)}`
