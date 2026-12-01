import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import { detectMimeType } from '~/utils/detect-mime-type'

/** Taille maximale d'une image importée depuis une URL. */
export const MAX_REMOTE_IMAGE_BYTES = 10 * 1024 * 1024
const FETCH_TIMEOUT_MS = 30_000

const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

/** Réseaux internes : jamais joignables depuis un import (métadonnées du cloud, services privés). */
const PRIVATE_NETWORKS = new BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
] as const) {
  PRIVATE_NETWORKS.addSubnet(network, prefix, 'ipv4')
}
for (const [network, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  // Pas de règle ::ffff:0:0/96 : BlockList rapporte déjà les adresses IPv4 mappées aux règles IPv4,
  // et cette règle couvrirait toutes les adresses IPv4.
] as const) {
  PRIVATE_NETWORKS.addSubnet(network, prefix, 'ipv6')
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address)
  if (family === 0) return false
  return !PRIVATE_NETWORKS.check(address, family === 4 ? 'ipv4' : 'ipv6')
}

async function readCapped(response: Response, maxBytes: number): Promise<Buffer | null> {
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) return null
  if (!response.body) return null

  const chunks: Uint8Array[] = []
  let total = 0
  const reader = response.body.getReader()
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}

/**
 * Télécharge une image fournie par un fichier d'import (URL d'un tiers). Refuse les hôtes qui se
 * résolvent vers un réseau interne, ne suit pas les redirections, plafonne la taille et n'accepte
 * que du JPEG, PNG ou WebP reconnu à ses octets : sans ces garde-fous, l'import servait à lire des
 * ressources internes et à les publier dans le bucket public sous l'apparence d'une image.
 */
export async function fetchRemoteImage(rawUrl: string): Promise<{ body: Buffer; contentType: string; ext: string } | null> {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null

  const hostname = url.hostname.replace(/^\[|\]$/g, '')
  const addresses = isIP(hostname) ? [hostname] : (await lookup(hostname, { all: true }).catch(() => [])).map((entry) => entry.address)
  if (addresses.length === 0 || !addresses.every(isPublicAddress)) return null

  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
  if (!response.ok) return null

  const body = await readCapped(response, MAX_REMOTE_IMAGE_BYTES)
  if (!body) return null
  const contentType = detectMimeType(body)
  if (!contentType || !(contentType in EXTENSIONS)) return null
  return { body, contentType, ext: EXTENSIONS[contentType] }
}
