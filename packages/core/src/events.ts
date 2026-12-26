import { z } from 'zod'

export const EVENT_SOURCES = ['manual', 'health-connect', 'spotify-api', 'import', 'system'] as const

/** Envelope de todo evento. O payload é validado depois, pelo schema do módulo dono do tipo. */
export const LifeEventSchema = z.object({
  /** UUID gerado no cliente: reenviar o mesmo evento não duplica. */
  id: z.uuid(),
  module: z.string().min(1),
  /** Ex.: `habit.checked`. Único entre todos os módulos. */
  type: z.string().regex(/^[a-z0-9]+(\.[a-z0-9-]+)+$/),
  occurredAt: z.iso.datetime({ offset: true }),
  payload: z.record(z.string(), z.unknown()),
  source: z.enum(EVENT_SOURCES),
})

export type LifeEvent = z.infer<typeof LifeEventSchema>

/** Id do evento que este desfaz (`payload.undoes`), ou nulo se for um evento comum. */
export function undoneId(event: LifeEvent): string | null {
  const id = event.payload['undoes']
  return typeof id === 'string' ? id : null
}

/**
 * Eventos que valem: sem os desfeitos e sem os que só desfazem. Como eventos nunca são
 * apagados, desfazer é registrar outro evento. Um módulo só desfaz os próprios eventos.
 */
export function effectiveEvents(events: readonly LifeEvent[]): LifeEvent[] {
  const undone = new Set(events.flatMap((e) => {
    const id = undoneId(e)
    return id === null ? [] : [`${e.module}|${id}`]
  }))
  return events.filter((e) => undoneId(e) === null && !undone.has(`${e.module}|${e.id}`))
}
export type EventSource = (typeof EVENT_SOURCES)[number]
