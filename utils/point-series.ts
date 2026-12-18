/** Most chunk reads one point's full series may take before the map offers it. */
export const MAX_POINT_READS = 8

interface ZarrJson {
  shape: number[]
  chunk_grid?: { configuration?: { chunk_shape?: number[] } }
  codecs?: { name: string; configuration?: { chunk_shape?: number[] } }[]
  attributes?: Record<string, unknown>
}

/** Chunks read for one point's full series along `axes`: a sharded array is read by its inner chunks. */
export const readsPerPoint = (
  meta: ZarrJson,
  axes: number | number[],
): number => {
  const shard = meta.codecs?.find((c) => c.name === 'sharding_indexed')
  const chunk =
    shard?.configuration?.chunk_shape ??
    meta.chunk_grid?.configuration?.chunk_shape
  if (!chunk) return Infinity
  return [axes]
    .flat()
    .reduce((n, i) => n * Math.ceil(meta.shape[i] / chunk[i]), 1)
}

/** Lines of a 1-d or 2-d C-order read, one per ensemble member; `along` is the series axis of `shape`. */
export const memberLines = (
  data: number[],
  shape: number[],
  along: number,
): number[][] => {
  if (shape.length < 2) return [data]
  const [a, b] = shape
  return along === 0
    ? Array.from({ length: b }, (_, m) =>
        Array.from({ length: a }, (_, t) => data[t * b + m]),
      )
    : Array.from({ length: a }, (_, m) => data.slice(m * b, (m + 1) * b))
}

/** Mean across lines at each step, ignoring NaN. */
export const lineMean = (lines: number[][]): number[] =>
  lines[0].map((_, t) => mean(lines.map((l) => l[t])))

/** Index of the coordinate value closest to `v`. */
export const nearestIndex = (coords: ArrayLike<number>, v: number): number => {
  let best = 0
  for (let i = 1; i < coords.length; i++)
    if (Math.abs(coords[i] - v) < Math.abs(coords[best] - v)) best = i
  return best
}

/** A longitude in the grid's convention: 0..360 grids take -180..180 clicks as their 0..360 twin. */
export const gridLon = (coords: ArrayLike<number>, lon: number): number => {
  let max = -Infinity
  for (let i = 0; i < coords.length; i++) max = Math.max(max, coords[i])
  return max > 180 ? (lon + 360) % 360 : lon
}

/** Stored values decoded as xarray does: fill value (already parsed, see map.ts fillValue) to NaN, then scale and offset. */
export const decodeCF = (
  raw: ArrayLike<number | bigint>,
  attrs: Record<string, unknown> = {},
  fill?: number,
): number[] => {
  const scale = Number(attrs['scale_factor'] ?? 1)
  const offset = Number(attrs['add_offset'] ?? 0)
  return Array.from(raw, (r) => {
    const v = Number(r)
    return v === fill || Number.isNaN(v) ? NaN : v * scale + offset
  })
}

const month = (label: string) => Number(label.slice(5, 7)) - 1

const mean = (xs: number[]) => {
  const ok = xs.filter(Number.isFinite)
  return ok.length ? ok.reduce((s, v) => s + v, 0) / ok.length : NaN
}

/** Mean of each calendar month over the record, from ISO date labels. */
export const climatology = (labels: string[], values: number[]): number[] =>
  Array.from({ length: 12 }, (_, m) =>
    mean(values.filter((_, i) => month(labels[i]) === m)),
  )

/** Each value minus its calendar month's mean. */
export const anomaly = (labels: string[], values: number[]): number[] => {
  const clim = climatology(labels, values)
  return values.map((v, i) => v - clim[month(labels[i])])
}

/** True when the labels are ISO dates, so monthly views make sense. */
export const hasDates = (labels: string[]) =>
  labels.length > 0 && /^\d{4}-\d{2}-\d{2}/.test(labels[0])

/** CSV of one row per label and one column per series, after a `#` line per note; NaN is left empty. */
export const toCsv = (
  header: string[],
  labels: string[],
  columns: number[][],
  notes: string[] = [],
) =>
  [
    ...notes.map((n) => `# ${n.replace(/\s+/g, ' ')}`),
    header.join(','),
    ...labels.map((l, i) =>
      [l, ...columns.map((c) => (Number.isFinite(c[i]) ? c[i] : ''))].join(','),
    ),
  ].join('\n') + '\n'

type Range = { offset: number; length: number } | { suffixLength: number }
interface Readable {
  get(key: any, opts?: any): Promise<Uint8Array | undefined>
  getRange?(key: any, range: Range, opts?: any): Promise<Uint8Array | undefined>
}

/**
 * The store's reads memoized by key and byte range, most recent first, within `budget` bytes. A point picked
 * inside chunks already read (32x32 cells of a time-series store) then needs no request. Signals are not passed
 * on: a cached read is shared, so one caller's abort must not fail another's.
 */
export const cachedStore = (store: Readable, budget = 64e6): Readable => {
  const reads = new Map<string, Promise<Uint8Array | undefined>>()
  const sizes = new Map<string, number>()
  let total = 0
  const memo = (key: string, read: () => Promise<Uint8Array | undefined>) => {
    const hit = reads.get(key)
    if (hit) {
      reads.delete(key)
      reads.set(key, hit)
      return hit
    }
    const p = read().then(
      (bytes) => {
        if (!reads.has(key)) return bytes
        sizes.set(key, bytes?.byteLength ?? 0)
        total += bytes?.byteLength ?? 0
        for (const [k] of reads) {
          if (total <= budget || k === key) break
          total -= sizes.get(k) ?? 0
          sizes.delete(k)
          reads.delete(k)
        }
        return bytes
      },
      (e) => {
        reads.delete(key)
        throw e
      },
    )
    reads.set(key, p)
    return p
  }
  return {
    get: (key) => memo(String(key), () => store.get(key)),
    getRange: store.getRange
      ? (key, range) =>
          memo(`${key}@${JSON.stringify(range)}`, () =>
            store.getRange!(key, range),
          )
      : undefined,
  }
}
