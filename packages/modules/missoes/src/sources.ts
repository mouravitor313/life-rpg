import type { ObjectiveDraft } from './actions.ts'

/** Algo que o app sabe contar. A lista é montada no app, porque um módulo não conhece os eventos do outro. */
export interface ObjectiveSource {
  label: string
  eventType: string
  match: Record<string, unknown> | null
}

type Counted = Pick<ObjectiveDraft, 'eventType' | 'match'>

/** Identifica a fonte nas opções do formulário; vazio = marcado à mão. */
export const sourceKey = ({ eventType, match }: Counted) => (eventType === null ? '' : JSON.stringify([eventType, match]))

/** Troca a fonte do objetivo. O título acompanha, a menos que tenha sido escrito à mão. */
export function pickSource(o: ObjectiveDraft, key: string, sources: readonly ObjectiveSource[]): ObjectiveDraft {
  const labelOf = (k: string) => sources.find((s) => sourceKey(s) === k)?.label ?? ''
  const next = sources.find((s) => sourceKey(s) === key)
  const title = o.title.trim() === '' || o.title === labelOf(sourceKey(o)) ? labelOf(key) : o.title
  return { ...o, title, eventType: next?.eventType ?? null, match: next?.match ?? null, target: next ? o.target : 1 }
}
