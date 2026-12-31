import { getHeapStatistics } from 'node:v8'

const INTERVAL_MS = process.env.NEXT_PUBLIC_APP_ENV === 'production' ? 60_000 : 10_000
const toMb = (bytes: number) => Math.round(bytes / 1024 / 1024)

export function startMemoryLog() {
  const heapLimitMb = toMb(getHeapStatistics().heap_size_limit)

  const log = () => {
    const { rss, heapUsed, heapTotal, external, arrayBuffers } = process.memoryUsage()
    console.log(
      `[memory] ${JSON.stringify({
        uptimeMin: Math.round(process.uptime() / 60),
        rssMb: toMb(rss),
        heapUsedMb: toMb(heapUsed),
        heapTotalMb: toMb(heapTotal),
        heapLimitMb,
        externalMb: toMb(external),
        arrayBuffersMb: toMb(arrayBuffers),
        nativeMb: toMb(rss - heapTotal - external),
      })}`,
    )
  }

  log()
  setInterval(log, INTERVAL_MS).unref()
}
