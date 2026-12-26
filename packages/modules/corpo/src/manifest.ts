import { defineModule } from '@life-rpg/core'
import { z } from 'zod'

export const WEIGHT_LOGGED = 'weight.logged'
export const STEPS_DAILY = 'steps.daily'
export const WALK_COMPLETED = 'walk.completed'
export const WORKOUT_COMPLETED = 'workout.completed'
export const MEAL_LOGGED = 'meal.logged'
export const BODY_EVENT_VOIDED = 'body.event-voided'

/** Marcos de passos do dia. Mudar exige um schema que ainda aceite os antigos. */
export const STEP_MILESTONES = [4000, 8000, 12000] as const

/** Os payloads são estritos: evento não se apaga, então nenhuma medida de saúde pode entrar nele. */
const RecordRef = z.strictObject({ recordId: z.uuid() })

export const corpo = defineModule({
  id: 'corpo',
  version: '0.1.0',
  events: {
    [WEIGHT_LOGGED]: RecordRef,
    [STEPS_DAILY]: z.strictObject({ day: z.iso.date(), milestone: z.literal(STEP_MILESTONES) }),
    [WALK_COMPLETED]: RecordRef,
    [WORKOUT_COMPLETED]: RecordRef,
    [MEAL_LOGGED]: RecordRef,
    [BODY_EVENT_VOIDED]: z.strictObject({ undoes: z.uuid() }),
  },
  // As regras de Vigor entram na [C09].
  xpRules: [],
})
