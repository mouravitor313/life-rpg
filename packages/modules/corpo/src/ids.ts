import { undoneId, type LifeEvent } from '@life-rpg/core'
import { BODY_EVENT_VOIDED } from './manifest.ts'
import type { RecordSource } from './records.ts'

/** 128 bits de hash (cyrb128). Só precisa espalhar bem; não é criptografia. */
function hash128(text: string): string {
  let [h1, h2, h3, h4] = [1779033703, 3144134277, 1013904242, 2773480762]
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i)
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067)
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233)
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213)
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179)
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067)
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233)
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213)
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179)
  return [h1 ^ h2 ^ h3 ^ h4, h2 ^ h1, h3 ^ h1, h4 ^ h1].map((h) => (h >>> 0).toString(16).padStart(8, '0')).join('')
}

/**
 * UUID v8 derivado do texto. Os ids já gravados dependem dele: mudar o cálculo ou o
 * formato das chaves abaixo faria a reimportação duplicar tudo.
 */
function uuid(text: string): string {
  const h = hash128(text)
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20)}`
}

/** Id de peso ou caminhada vindo de fora. Registro manual usa um UUID aleatório do formulário. */
export const recordId = (
  ownerId: string, kind: 'weight' | 'walk', source: Exclude<RecordSource, 'manual'>, externalId: string,
) => uuid(`${ownerId}|${kind}|${source}|${externalId}`)

/** Id do total de passos: um por fonte, dia e fuso, também no manual. */
export const stepsRecordId = (
  ownerId: string, source: Exclude<RecordSource, 'ble'>, day: string, timeZone: string,
) => uuid(`${ownerId}|steps|${source}|${day}|${timeZone}`)

export const settingsId = (ownerId: string) => uuid(`${ownerId}|settings`)

/** `key` é o `recordId`; em `steps.daily`, use `stepsEventKey`. */
export const eventId = (ownerId: string, type: string, key: string, attempt = 0) =>
  uuid(`${ownerId}|${type}|${key}|${attempt}`)

export const stepsEventKey = (day: string, milestone: number) => `${day}|${milestone}`

/** O mesmo evento sempre dá o mesmo id para o evento que o anula. */
export const voidId = (ownerId: string, undoneEventId: string) =>
  uuid(`${ownerId}|${BODY_EVENT_VOIDED}|${undoneEventId}`)

/**
 * Id da primeira tentativa ainda não anulada, já registrada ou não. `history` é o
 * histórico completo, com os eventos anulados.
 */
export function currentEventId(
  ownerId: string, type: string, key: string, history: readonly LifeEvent[],
): string {
  const undone = new Set(history.map(undoneId))
  let attempt = 0
  while (undone.has(eventId(ownerId, type, key, attempt))) attempt++
  return eventId(ownerId, type, key, attempt)
}
