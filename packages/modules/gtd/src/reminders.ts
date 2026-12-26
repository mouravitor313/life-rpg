import { isOpen, type GtdItem, type Repeat } from './item.ts'

const DEFAULT_TIME = '09:00'

/** Próximo horário depois de `from`, no relógio do aparelho. `day` é o dia escolhido na repetição mensal. */
function step(from: Date, repeat: Repeat, day: number | null): Date {
  const next = new Date(from)
  if (repeat === 'daily') next.setDate(next.getDate() + 1)
  else if (repeat === 'weekly') next.setDate(next.getDate() + 7)
  else {
    next.setDate(1)
    next.setMonth(next.getMonth() + 1)
    const last = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate()
    next.setDate(Math.min(day ?? from.getDate(), last))
  }
  return next
}

/** Primeira repetição depois de `after` e do lembrete atual. */
export function nextOccurrence(item: Pick<GtdItem, 'remindAt' | 'repeat' | 'repeatDay'>, after: Date): string | null {
  if (item.remindAt === null || item.repeat === null) return null
  let at = step(new Date(item.remindAt), item.repeat, item.repeatDay)
  while (at <= after) at = step(at, item.repeat, item.repeatDay)
  return at.toISOString()
}

/**
 * Horários futuros a agendar. Um lembrete que se repete toca de novo mesmo sem ser
 * concluído; por isso vão várias datas, renovadas a cada vez que o app abre.
 */
export function upcomingReminders(item: GtdItem, now: Date, count = 14): string[] {
  if (!isOpen(item) || item.remindAt === null) return []
  const result: string[] = []
  let at: string | null = Date.parse(item.remindAt) > now.getTime() ? item.remindAt : nextOccurrence(item, now)
  while (at !== null && result.length < count) {
    result.push(at)
    at = nextOccurrence({ ...item, remindAt: at }, now)
  }
  return result
}

export const isOverdue = (item: GtdItem, now: Date) =>
  isOpen(item) && item.remindAt !== null && Date.parse(item.remindAt) <= now.getTime()

const two = (n: number) => String(n).padStart(2, '0')

/** Data (DD/MM/AAAA) e hora (HH:MM) no relógio do aparelho. */
export function reminderParts(iso: string): { date: string; time: string } {
  const d = new Date(iso)
  return {
    date: `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`,
    time: `${two(d.getHours())}:${two(d.getMinutes())}`,
  }
}

/** Lê o que foi digitado: "5/1", "05/01/2027", "0730", "7:30". Sem ano, vale a próxima vez que a data chega. */
export function parseReminder(dateText: string, timeText: string, now: Date): string | null {
  if (dateText.trim() === '') {
    if (timeText.trim() === '') return null
    throw new Error('Escolha também a data do lembrete.')
  }
  const date = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?$/.exec(dateText.trim())
  if (!date) throw new Error('Use a data no formato DD/MM/AAAA.')
  const time = /^([01]?\d|2[0-3]):?([0-5]\d)$/.exec(timeText.trim() || DEFAULT_TIME)
  if (!time) throw new Error('Use o horário no formato HH:MM.')

  const [day, month] = [Number(date[1]), Number(date[2])]
  const build = (year: number) => new Date(year, month - 1, day, Number(time[1]), Number(time[2]))
  let at = build(date[3] === undefined ? now.getFullYear() : Number(date[3]))
  if (date[3] === undefined && at < now) at = build(now.getFullYear() + 1)
  if (at.getDate() !== day || at.getMonth() !== month - 1) throw new Error('Essa data não existe.')
  return at.toISOString()
}
