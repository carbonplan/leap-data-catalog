/** @jsxImportSource theme-ui */
'use client'
import { CodeBlock } from '@/components/code-block'
import { chipSx, controlSx, labelSx, pressedSx } from '@/components/styles'
import { fillValue } from '@/utils/map'
import {
  anomaly,
  cachedStore,
  climatology,
  decodeCF,
  gridLon,
  hasDates,
  MAX_POINT_READS,
  nearestIndex,
  readsPerPoint,
  toCsv,
} from '@/utils/point-series'
import {
  arraysFromStore,
  coordLabels,
  type ArrayMeta,
} from '@/utils/store-schema'
import type { IcechunkStore } from 'icechunk-js'
import { useEffect, useState } from 'react'

const LAT = new Set(['lat', 'latitude'])
const LON = new Set(['lon', 'longitude'])
const MONTHS = 'JFMAMJJASOND'.split('')
const MODES = {
  series: 'Time series',
  cycle: 'Annual cycle',
  anomaly: 'Anomaly',
} as const
type Mode = keyof typeof MODES

interface Source {
  store: IcechunkStore
  /** The store's reads, cached: picks in chunks already read make no requests. */
  reader: ReturnType<typeof cachedStore>
  arrays: ArrayMeta[]
}

// shortcut: time-series stores have no group, so arrays are read from the root; add a group prop if one ever has.
const sources = new Map<string, Promise<Source>>()
const source = (url: string) => {
  if (!sources.has(url))
    sources.set(
      url,
      import('icechunk-js').then(async ({ IcechunkStore }) => {
        const store = await IcechunkStore.open(url)
        return {
          store,
          reader: cachedStore(store),
          arrays: arraysFromStore(store),
        }
      }),
    )
  return sources.get(url)!
}

const axes = (a: ArrayMeta) => ({
  lat: a.dims.find((d) => LAT.has(d)),
  lon: a.dims.find((d) => LON.has(d)),
  time: a.dims.find((d) => !LAT.has(d) && !LON.has(d)),
})

/** Chunk reads for one point's full series of `variable`, or undefined when the store cannot give one. */
export const pointReads = async (
  url: string,
  variable: string,
): Promise<number | undefined> => {
  const { store, arrays } = await source(url)
  const a = arrays.find((v) => v.name === variable)
  if (!a || a.dims.length !== 3) return
  const { lat, lon, time } = axes(a)
  if (!lat || !lon || !time) return
  return readsPerPoint(
    store.getMetadata(`/${a.path}`) as any,
    a.dims.indexOf(time),
  )
}

/** Whether the map should offer a time series for `variable` from this store. */
export const offersSeries = async (url: string, variable: string) =>
  ((await pointReads(url, variable)) ?? Infinity) <= MAX_POINT_READS

interface Series {
  labels: string[]
  values: number[]
  lat: number
  lon: number
  dims: ReturnType<typeof axes>
  reads: number
}

async function loadSeries(
  url: string,
  variable: string,
  lat: number,
  lon: number,
): Promise<Series> {
  const zarr = await import('zarrita')
  const { store, reader, arrays } = await source(url)
  const a = arrays.find((v) => v.name === variable)
  if (!a) throw new Error(`no ${variable} in the time-series store`)
  const dims = axes(a)
  const coord = (name?: string) => {
    const c = arrays.find((v) => v.name === name && v.dims.length === 1)
    if (!c) throw new Error(`no ${name} coordinate`)
    return c
  }
  const root = zarr.root(reader as any)
  const read = async (m: ArrayMeta, sel?: (number | null)[]) => {
    const array = await zarr.open.v3(root.resolve(m.path), { kind: 'array' })
    return (await zarr.get(array, sel)).data as ArrayLike<number>
  }
  const [lats, lons] = await Promise.all([
    read(coord(dims.lat)),
    read(coord(dims.lon)),
  ])
  const iy = nearestIndex(lats, lat)
  const ix = nearestIndex(lons, gridLon(lons, lon))
  const at = a.dims.map((d) =>
    d === dims.lat ? iy : d === dims.lon ? ix : null,
  )
  const [raw, labels] = await Promise.all([
    read(a, at),
    coordLabels(reader, coord(dims.time)),
  ])
  return {
    labels,
    values: decodeCF(raw, a.attrs, fillValue(a.attrs?.['_FillValue'])),
    lat: Number(lats[iy]),
    lon: Number(lons[ix]),
    dims,
    reads: readsPerPoint(
      store.getMetadata(`/${a.path}`) as any,
      a.dims.indexOf(dims.time!),
    ),
  }
}

const round = (x: number) => String(Math.round(x * 1000) / 1000)

const snippet = (variable: string, s: Series, mode: Mode) => {
  const { lat, lon, time } = s.dims
  const by = `point.groupby('${time}.month')`
  return [
    `point = ts['${variable}'].sel(${lat}=${round(s.lat)}, ${lon}=${round(s.lon)}, method='nearest')`,
    mode === 'cycle'
      ? `${by}.mean().plot()`
      : mode === 'anomaly'
        ? `(${by} - ${by}.mean()).plot()`
        : 'point.plot()',
  ].join('\n')
}

const W = 1000
const H = 220
const LEFT = 56
const BOTTOM = 200

const path = (
  ys: number[],
  x: (i: number) => number,
  y: (v: number) => number,
) => {
  let d = ''
  let pen = false
  ys.forEach((v, i) => {
    if (!Number.isFinite(v)) return void (pen = false)
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`
    pen = true
  })
  return d
}

const fmt = (x: number) =>
  Math.abs(x) >= 1000 || (x !== 0 && Math.abs(x) < 0.01)
    ? x.toExponential(1)
    : String(+x.toFixed(2))

const Chart = ({
  ys,
  ticks,
  cursor,
  zero,
  onSeek,
  label,
}: {
  ys: number[]
  ticks: { i: number; label: string }[]
  cursor?: number
  zero: boolean
  onSeek?: (i: number) => void
  label: string
}) => {
  const finite = ys.filter(Number.isFinite)
  const lo = Math.min(...finite, ...(zero ? [0] : []))
  const hi = Math.max(...finite, ...(zero ? [0] : []))
  const x = (i: number) =>
    LEFT + (i / Math.max(1, ys.length - 1)) * (W - LEFT - 4)
  const y = (v: number) => BOTTOM - 6 - ((v - lo) / (hi - lo || 1)) * 180
  const seek = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!onSeek) return
    const box = e.currentTarget.getBoundingClientRect()
    const at = ((e.clientX - box.left) / box.width) * W
    onSeek(
      Math.max(
        0,
        Math.min(
          ys.length - 1,
          Math.round(((at - LEFT) / (W - LEFT - 4)) * (ys.length - 1)),
        ),
      ),
    )
  }
  const text = { fontFamily: 'mono', fontSize: '11px', fill: 'secondary' }
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role='img'
      aria-label={label}
      onClick={seek}
      sx={{
        display: 'block',
        width: '100%',
        height: 'auto',
        cursor: onSeek ? 'pointer' : 'default',
      }}
    >
      {zero && (
        <line x1={LEFT} x2={W} y1={y(0)} y2={y(0)} sx={{ stroke: 'muted' }} />
      )}
      <line x1={LEFT} x2={W} y1={BOTTOM} y2={BOTTOM} sx={{ stroke: 'line' }} />
      <text x={0} y={14} sx={text}>
        {fmt(hi)}
      </text>
      <text x={0} y={BOTTOM - 6} sx={text}>
        {fmt(lo)}
      </text>
      {ticks.map((t, k) => (
        <text
          key={t.i}
          x={x(t.i)}
          y={H - 4}
          textAnchor={k === ticks.length - 1 ? 'end' : 'middle'}
          sx={text}
        >
          {t.label}
        </text>
      ))}
      {cursor !== undefined && (
        <line
          x1={x(cursor)}
          x2={x(cursor)}
          y1={0}
          y2={BOTTOM}
          strokeDasharray='3 3'
          sx={{ stroke: 'secondary' }}
        />
      )}
      <path
        d={path(ys, x, y)}
        fill='none'
        strokeWidth={1.4}
        strokeLinejoin='round'
        sx={{ stroke: 'text' }}
      />
    </svg>
  )
}

const yearTicks = (labels: string[], dated: boolean) => {
  const n = Math.min(8, labels.length)
  return Array.from({ length: n }, (_, k) => {
    const i = Math.round((k / Math.max(1, n - 1)) * (labels.length - 1))
    return { i, label: dated ? labels[i].slice(0, 4) : labels[i] }
  })
}

interface PointSeriesProps {
  url: string
  variable: string
  lat: number
  lon: number
  units?: string
  /** Index of the map's time step, drawn as a cursor. */
  cursor?: number
  /** Moves the map to a time step clicked on the chart. */
  onSeek?: (i: number) => void
}

/** One point's full series from a time-series store. Key it by variable and point: it loads once on mount. */
export const PointSeries = ({
  url,
  variable,
  lat,
  lon,
  units,
  cursor,
  onSeek,
}: PointSeriesProps) => {
  const [series, setSeries] = useState<Series>()
  const [error, setError] = useState<string>()
  const [mode, setMode] = useState<Mode>('series')

  useEffect(() => {
    let stale = false
    loadSeries(url, variable, lat, lon)
      .then((s) => !stale && setSeries(s))
      .catch((e: Error) => !stale && setError(e.message))
    return () => {
      stale = true
    }
  }, [url, variable, lat, lon])

  if (error)
    return (
      <p sx={{ m: 0, fontSize: 1, color: 'red' }}>
        Could not load the time series: {error}
      </p>
    )
  if (!series)
    return (
      <p sx={{ m: 0, fontSize: 1, color: 'secondary' }}>
        Loading the time series...
      </p>
    )

  const dated = hasDates(series.labels)
  const ys =
    mode === 'cycle'
      ? climatology(series.labels, series.values)
      : mode === 'anomaly'
        ? anomaly(series.labels, series.values)
        : series.values
  const ticks =
    mode === 'cycle'
      ? MONTHS.map((label, i) => ({ i, label }))
      : yearTicks(series.labels, dated)
  const at =
    cursor === undefined || cursor >= series.labels.length
      ? undefined
      : mode === 'cycle'
        ? Number(series.labels[cursor].slice(5, 7)) - 1
        : cursor
  const download = () => {
    const csv = toCsv(
      [series.dims.time ?? 'time', variable],
      series.labels,
      series.values,
    )
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    a.download = `${variable}_${round(series.lat)}_${round(series.lon)}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <div sx={{ display: 'grid', gap: 2 }}>
      <div
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 2,
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <span sx={labelSx}>
          {series.labels[0]} to {series.labels.at(-1)}
          {units ? ` · ${units}` : ''} · {series.reads}{' '}
          {series.reads === 1 ? 'request' : 'requests'}
        </span>
        {dated && (
          <div sx={{ display: 'flex', gap: 1 }}>
            {(Object.keys(MODES) as Mode[]).map((m) => (
              <button
                key={m}
                type='button'
                aria-pressed={mode === m}
                onClick={() => setMode(m)}
                sx={{ ...chipSx, ...(mode === m && pressedSx) }}
              >
                {MODES[m]}
              </button>
            ))}
          </div>
        )}
      </div>
      <Chart
        ys={ys}
        ticks={ticks}
        cursor={at}
        zero={mode === 'anomaly'}
        onSeek={mode === 'cycle' ? undefined : onSeek}
        label={`${MODES[mode]} of ${variable} at ${round(series.lat)}, ${round(series.lon)}`}
      />
      <CodeBlock code={snippet(variable, series, mode)} />
      <button
        type='button'
        onClick={download}
        sx={{ ...controlSx, justifySelf: 'start' }}
      >
        Download CSV
      </button>
    </div>
  )
}
