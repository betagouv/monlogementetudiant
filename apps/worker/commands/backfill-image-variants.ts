import { GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3'
import { env } from '~/server/env'
import { IMAGE_CACHE_PREFIX, PURGE_ARCHIVE_PREFIX, s3, uploadImageVariants } from '~/server/services/s3'
import { hasImageVariants, IMAGE_VARIANT_PREFIX, imageVariantKeys } from '~/utils/image-variants'

interface BackfillImageVariantsOptions {
  dryRun?: boolean
  verbose?: boolean
  limit?: number
  concurrency?: number
  prefix?: string
}

const DEFAULT_CONCURRENCY = 2
const EXCLUDED_PREFIXES = [IMAGE_CACHE_PREFIX, PURGE_ARCHIVE_PREFIX]

type Outcome = 'generated' | 'fallback' | 'error'

async function listKeys(prefix: string): Promise<string[]> {
  const keys: string[] = []
  let continuationToken: string | undefined

  do {
    const response = await s3.send(
      new ListObjectsV2Command({ Bucket: env.S3_BUCKET, Prefix: prefix, ContinuationToken: continuationToken }),
    )
    for (const object of response.Contents ?? []) {
      if (object.Key) keys.push(object.Key)
    }
    continuationToken = response.NextContinuationToken
  } while (continuationToken)

  return keys
}

function selectPendingKeys(sourceKeys: string[], variantKeys: Set<string>): string[] {
  return sourceKeys.filter(
    (key) =>
      hasImageVariants(key) &&
      !EXCLUDED_PREFIXES.some((excluded) => key.startsWith(excluded)) &&
      !imageVariantKeys(key).every((variantKey) => variantKeys.has(variantKey)),
  )
}

async function backfillKey(key: string, options: BackfillImageVariantsOptions): Promise<Outcome> {
  try {
    const response = await s3.send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }))
    if (!response.Body) throw new Error('objet vide')
    const source = Buffer.from(await response.Body.transformToByteArray())
    const { fallback } = await uploadImageVariants(key, source, response.ContentType ?? 'application/octet-stream')

    if (fallback) console.warn(`  ⚠️  ${key} : illisible par sharp, original recopié tel quel`)
    else if (options.verbose) console.log(`  ✅ ${key}`)
    return fallback ? 'fallback' : 'generated'
  } catch (error) {
    console.error(`  ❌ ${key} : ${error instanceof Error ? error.message : String(error)}`)
    return 'error'
  }
}

export async function backfillImageVariants(options: BackfillImageVariantsOptions): Promise<void> {
  const prefix = options.prefix ?? ''
  const concurrency = options.concurrency ?? DEFAULT_CONCURRENCY

  console.log(`🖼️  Backfill des variantes d'images sur ${env.S3_BUCKET}`)
  console.log(`   Préfixe : ${prefix || '(bucket entier)'}`)
  if (options.dryRun) console.log('   Mode dry-run — aucune écriture S3')

  process.stdout.write('   Listage des objets...')
  const sourceKeys = await listKeys(prefix)
  const variantKeys = new Set(await listKeys(`${IMAGE_VARIANT_PREFIX}${prefix}`))
  const pending = selectPendingKeys(sourceKeys, variantKeys)
  const keys = options.limit ? pending.slice(0, options.limit) : pending
  console.log(` ${sourceKeys.length} objet(s), ${pending.length} image(s) sans variantes complètes`)

  if (options.dryRun) {
    if (options.verbose) for (const key of keys) console.log(`  🔍 ${key}`)
    return
  }

  const counts: Record<Outcome, number> = { generated: 0, fallback: 0, error: 0 }

  for (let i = 0; i < keys.length; i += concurrency) {
    const outcomes = await Promise.all(keys.slice(i, i + concurrency).map((key) => backfillKey(key, options)))
    for (const outcome of outcomes) counts[outcome]++
    if (!options.verbose) process.stdout.write(`\r   Traitées [${Math.min(i + concurrency, keys.length)}/${keys.length}]`)
  }

  if (!options.verbose && keys.length > 0) process.stdout.write('\n')
  console.log(`\n📊 ${counts.generated} générées · ${counts.fallback} recopiées telles quelles · ${counts.error} en erreur`)

  if (counts.error > 0) process.exitCode = 1
}

export const __testing = { selectPendingKeys }
