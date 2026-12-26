export const ATTRIBUTES = [
  'vigor',
  'mente',
  'oficio',
  'riqueza',
  'vinculos',
  'cultura',
  'disciplina',
] as const

export type Attribute = (typeof ATTRIBUTES)[number]

export const MAX_LEVEL = 100

/** XP necessário para subir do nível `level` para o seguinte. */
export function xpToNextLevel(level: number): number {
  return Math.round(100 * Math.pow(level, 1.5))
}

/** XP acumulado necessário para estar no nível `level` (nível 1 = 0 XP). */
export function xpForLevel(level: number): number {
  let total = 0
  for (let l = 1; l < level; l++) total += xpToNextLevel(l)
  return total
}

export interface LevelProgress {
  level: number
  /** XP já acumulado dentro do nível atual. */
  xpIntoLevel: number
  /** XP que falta para o próximo nível; 0 no nível máximo. */
  xpToNext: number
}

export function levelFromXp(totalXp: number): LevelProgress {
  let level = 1
  let remaining = Math.max(0, totalXp)
  while (level < MAX_LEVEL && remaining >= xpToNextLevel(level)) {
    remaining -= xpToNextLevel(level)
    level++
  }
  return {
    level,
    xpIntoLevel: level === MAX_LEVEL ? 0 : remaining,
    xpToNext: level === MAX_LEVEL ? 0 : xpToNextLevel(level) - remaining,
  }
}

/** Atributo sem evento há `days` dias fica "enferrujado": mostra um selo, não perde nível. */
export function isRusty(lastEventAt: Date | null, now: Date, days = 14): boolean {
  if (lastEventAt === null) return false
  return now.getTime() - lastEventAt.getTime() > days * 86_400_000
}
