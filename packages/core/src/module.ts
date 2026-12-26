import type { z } from 'zod'
import type { Attribute } from './attributes.ts'
import { LifeEventSchema, type LifeEvent } from './events.ts'

export interface XpRule {
  /** Identificador estável da regra; vai para o ledger. */
  id: string
  /** Tipo de evento que dispara a regra. */
  on: string
  attribute: Attribute
  /** XP do evento. Retornar 0 ou menos não gera lançamento. */
  xp: (event: LifeEvent) => number
  /** Teto de XP desta regra por dia, para evitar inflação. */
  dailyCap?: number
}

export interface ModuleManifest {
  id: string
  version: string
  /** Tipos de evento que o módulo emite, com o schema do payload. */
  events: Record<string, z.ZodType>
  xpRules: XpRule[]
}

export function defineModule<const M extends ModuleManifest>(manifest: M): M {
  return manifest
}

export type ValidationResult =
  | { ok: true; event: LifeEvent }
  | { ok: false; error: string }

export interface ModuleRegistry {
  modules: readonly ModuleManifest[]
  rulesFor(eventType: string): readonly XpRule[]
  /** Valida o envelope e o payload contra o schema do módulo dono do tipo. */
  validate(input: unknown): ValidationResult
}

export function createRegistry(modules: readonly ModuleManifest[]): ModuleRegistry {
  const owners = new Map<string, ModuleManifest>()
  const rules = new Map<string, XpRule[]>()
  const moduleIds = new Set<string>()
  const ruleIds = new Set<string>()

  for (const mod of modules) {
    if (moduleIds.has(mod.id)) throw new Error(`Módulo duplicado: ${mod.id}`)
    moduleIds.add(mod.id)
    for (const type of Object.keys(mod.events)) {
      const owner = owners.get(type)
      if (owner) throw new Error(`Evento ${type} declarado por ${owner.id} e ${mod.id}`)
      owners.set(type, mod)
    }
  }

  // Regras são registradas depois dos eventos: um módulo pode pontuar evento de outro.
  for (const mod of modules) {
    for (const rule of mod.xpRules) {
      const fullId = `${mod.id}/${rule.id}`
      if (ruleIds.has(fullId)) throw new Error(`Regra duplicada: ${fullId}`)
      ruleIds.add(fullId)
      if (!owners.has(rule.on)) throw new Error(`Regra ${fullId} escuta evento desconhecido: ${rule.on}`)
      const list = rules.get(rule.on) ?? []
      list.push({ ...rule, id: fullId })
      rules.set(rule.on, list)
    }
  }

  return {
    modules,
    rulesFor: (eventType) => rules.get(eventType) ?? [],
    validate(input) {
      const envelope = LifeEventSchema.safeParse(input)
      if (!envelope.success) return { ok: false, error: envelope.error.message }
      const event = envelope.data
      const owner = owners.get(event.type)
      if (!owner) return { ok: false, error: `Tipo de evento desconhecido: ${event.type}` }
      if (owner.id !== event.module) {
        return { ok: false, error: `Evento ${event.type} pertence a ${owner.id}, não a ${event.module}` }
      }
      const schema = owner.events[event.type]
      const payload = schema?.safeParse(event.payload)
      if (!payload?.success) {
        return { ok: false, error: payload?.error.message ?? 'Schema ausente' }
      }
      return { ok: true, event }
    },
  }
}
