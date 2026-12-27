/** Faixas IPv4 que não são da internet pública: locais, privadas, de metadados, de teste e reservadas. */
const BLOCKED_V4: readonly (readonly [string, number])[] = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
]

const v4 = (address: string) => address.split('.').reduce((n, part) => n * 256 + Number(part), 0)

export const isIPv4 = (host: string) => /^\d{1,3}(\.\d{1,3}){3}$/.test(host) && host.split('.').every((p) => Number(p) <= 255)

/** Só endereço da internet pública. O que não for reconhecido é recusado. */
export function isPublicAddress(address: string): boolean {
  if (isIPv4(address)) {
    const n = v4(address)
    return !BLOCKED_V4.some(([base, bits]) => Math.floor(n / 2 ** (32 - bits)) === Math.floor(v4(base) / 2 ** (32 - bits)))
  }
  let host: string
  try {
    host = new URL(`http://[${address}]`).hostname.slice(1, -1)
  } catch {
    return false
  }
  const [first = 0, second = 0] = host.split('::')[0]!.split(':').map((part) => parseInt(part || '0', 16))
  // 2000::/3 é a única faixa pública. Fora dela ficam ::1, fc00::, fe80::, ::ffff:127.0.0.1 e 64:ff9b::.
  if (first < 0x2000 || first > 0x3fff) return false
  if (first === 0x2001 && (second < 0x200 || second === 0xdb8)) return false // Teredo, reservados e documentação
  if (first === 0x2002) return false // 6to4: leva um IPv4 embutido
  return !(first === 0x3fff && second < 0x1000)
}
