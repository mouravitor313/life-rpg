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
export type EventSource = (typeof EVENT_SOURCES)[number]
