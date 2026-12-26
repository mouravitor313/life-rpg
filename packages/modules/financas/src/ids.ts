/**
 * UUID v8 derivado de um texto: o mesmo fato, em qualquer aparelho, dá sempre o mesmo id.
 * Não é criptográfico; só precisa espalhar bem as poucas chaves deste módulo.
 */
export function stableId(key: string): string {
  const lanes: [number, number][] = [
    [0x811c9dc5, 0x01000193], [0x9e3779b9, 0x85ebca6b], [0xc2b2ae35, 0x27d4eb2f], [0x165667b1, 0x9e3779b1],
  ]
  const hex = lanes
    .map(([seed, prime]) => {
      let h = seed
      for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), prime)
      h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
      h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
      return ((h ^ (h >>> 16)) >>> 0).toString(16).padStart(8, '0')
    })
    .join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`
}
