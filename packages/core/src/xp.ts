import { ATTRIBUTES, levelFromXp, type Attribute, type LevelProgress } from './attributes.ts'
import { effectiveEvents, type LifeEvent } from './events.ts'
import type { ModuleRegistry } from './module.ts'

export interface XpEntry {
  eventId: string
  rule: string
  attribute: Attribute
  amount: number
  occurredAt: string
}

/** Fuso que define "o dia" no app inteiro. */
export const DEFAULT_TIME_ZONE = 'America/Sao_Paulo'

export interface ScoreOptions {
  /** Fuso usado para definir "o dia" no teto diário. */
  timeZone?: string
}

const dayFormatters = new Map<string, Intl.DateTimeFormat>()

/** Dia local (AAAA-MM-DD) de um instante, no fuso dado. */
export function localDay(iso: string, timeZone: string): string {
  let fmt = dayFormatters.get(timeZone)
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    dayFormatters.set(timeZone, fmt)
  }
  return fmt.format(new Date(iso))
}

/**
 * Converte eventos em lançamentos de XP. Função pura e determinística: rodar de novo
 * sobre o mesmo histórico dá o mesmo ledger, então mudar uma regra é só recalcular.
 * Evento desfeito não pontua nem gasta o teto do dia.
 */
export function scoreEvents(
  events: readonly LifeEvent[],
  registry: ModuleRegistry,
  options: ScoreOptions = {},
): XpEntry[] {
  const timeZone = options.timeZone ?? DEFAULT_TIME_ZONE
  const ordered = effectiveEvents(events).sort(
    (a, b) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || a.id.localeCompare(b.id),
  )
  const usedByRuleDay = new Map<string, number>()
  const seen = new Set<string>()
  const ledger: XpEntry[] = []

  for (const event of ordered) {
    if (seen.has(event.id)) continue
    seen.add(event.id)

    for (const rule of registry.rulesFor(event.type)) {
      let amount = Math.round(rule.xp(event))
      if (!(amount > 0)) continue

      if (rule.dailyCap !== undefined) {
        const key = `${rule.id}|${localDay(event.occurredAt, timeZone)}`
        const used = usedByRuleDay.get(key) ?? 0
        amount = Math.min(amount, rule.dailyCap - used)
        if (amount <= 0) continue
        usedByRuleDay.set(key, used + amount)
      }

      ledger.push({
        eventId: event.id,
        rule: rule.id,
        attribute: rule.attribute,
        amount,
        occurredAt: event.occurredAt,
      })
    }
  }
  return ledger
}

export interface XpDay {
  /** Dia local, AAAA-MM-DD. */
  day: string
  total: number
  /** Do mais recente para o mais antigo. */
  entries: XpEntry[]
}

/** Lançamentos de um atributo agrupados por dia local, do mais recente para o mais antigo. */
export function xpHistory(
  ledger: readonly XpEntry[],
  attribute: Attribute,
  options: ScoreOptions = {},
): XpDay[] {
  const timeZone = options.timeZone ?? DEFAULT_TIME_ZONE
  const entries = ledger
    .filter((e) => e.attribute === attribute)
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
  const days: XpDay[] = []
  for (const entry of entries) {
    const day = localDay(entry.occurredAt, timeZone)
    let last = days.at(-1)
    if (last?.day !== day) {
      last = { day, total: 0, entries: [] }
      days.push(last)
    }
    last.total += entry.amount
    last.entries.push(entry)
  }
  return days
}

export interface CharacterSheet {
  attributes: Record<Attribute, LevelProgress & { totalXp: number }>
  totalXp: number
  /** Nível do personagem: média dos níveis dos atributos, arredondada para baixo. */
  level: number
}

export function buildSheet(ledger: readonly XpEntry[]): CharacterSheet {
  const totals = Object.fromEntries(ATTRIBUTES.map((a) => [a, 0])) as Record<Attribute, number>
  for (const entry of ledger) totals[entry.attribute] += entry.amount

  const attributes = Object.fromEntries(
    ATTRIBUTES.map((a) => [a, { totalXp: totals[a], ...levelFromXp(totals[a]) }]),
  ) as CharacterSheet['attributes']

  const levelSum = ATTRIBUTES.reduce((sum, a) => sum + attributes[a].level, 0)
  return {
    attributes,
    totalXp: ATTRIBUTES.reduce((sum, a) => sum + totals[a], 0),
    level: Math.floor(levelSum / ATTRIBUTES.length),
  }
}
