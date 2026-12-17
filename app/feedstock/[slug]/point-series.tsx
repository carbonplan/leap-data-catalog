/** @jsxImportSource theme-ui */
'use client'
import { CodeBlock } from '@/components/code-block'
import { buttonSx, labelSx } from '@/components/styles'
import { ToggleTag } from '@/components/toggle-tag'
import { fillValue } from '@/utils/map'
import {
  anomaly,
  cachedStore,
  climatology,
  decodeCF,
  gridLon,
  hasDates,
  lineMean,
  MAX_POINT_READS,
  memberLines,
  nearestIndex,
  readsPerPoint,
  toCsv,
} from '@/utils/point-series'
import { pyCall } from '@/utils/snippet'
import {
  arraysFromStore,
  coordLabels,
  type ArrayMeta,
} from '@/utils/store-schema'
import { Button } from '@carbonplan/components'
import { Down } from '@carbonplan/icons'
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

// dynamical.org forecasts: one init time's series along lead time, every ensemble member.
const INIT = 'init_time'
const LEAD = 'lead_time'
const MEMBER = 'ensemble_member'

const axes = (a: ArrayMeta) => {
  const forecast = a.dims.includes(INIT) && a.dims.includes(LEAD)
  return {
    lat: a.dims.find((d) => LAT.has(d)),
    lon: a.dims.find((d) => LON.has(d)),
    time: forecast ? LEAD : a.dims.find((d) => !LAT.has(d) && !LON.has(d)),
    init: forecast ? INIT : undefined,
    member: forecast ? a.dims.find((d) => d === MEMBER) : undefined,
  }
}

/** Axes read whole for one point: time, and ensemble members if any. */
const seriesAxes = (a: ArrayMeta, d: ReturnType<typeof axes>) =>
  [d.time, d.member].filter((x) => x).map((x) => a.dims.indexOf(x!))

/** Chunk reads for one point's full series of `variable`, or undefined when the store cannot give one. */
export const pointReads = async (
  url: string,
  variable: string,
): Promise<number | undefined> => {
  const { store, arrays } = await source(url)
  const a = arrays.find((v) => v.name === variable)
  if (!a) return
  const d = axes(a)
  const n = 3 + (d.init ? 1 : 0) + (d.member ? 1 : 0)
  if (!d.lat || !d.lon || !d.time || a.dims.length !== n) return
  return readsPerPoint(store.getMetadata(`/${a.path}`) as any, seriesAxes(a, d))
}

/** ok: the store gives a series at a point; chunks: it has the variable, chunked for maps; missing: it lacks it. */
export type SeriesStatus = 'ok' | 'chunks' | 'missing'

/** Each variable's SeriesStatus in this store, from its metadata alone. */
export const seriesStatus = async (
  url: string,
  names: string[],
): Promise<Record<string, SeriesStatus>> => {
  const { arrays } = await source(url)
  const status = async (n: string): Promise<SeriesStatus> =>
    !arrays.some((a) => a.name === n)
      ? 'missing'
      : ((await pointReads(url, n)) ?? Infinity) <= MAX_POINT_READS
        ? 'ok'
        : 'chunks'
  return Object.fromEntries(
    await Promise.all(names.map(async (n) => [n, await status(n)])),
  )
}

interface Series {
  labels: string[]
  values: number[]
  /** Ensemble members, one line each; `values` is then their mean. */
  members?: number[][]
  init?: string
  lat: number
  lon: number
  dims: ReturnType<typeof axes>
}

async function loadSeries(
  url: string,
  variable: string,
  lat: number,
  lon: number,
  init?: string,
): Promise<Series> {
  const zarr = await import('zarrita')
  const { reader, arrays } = await source(url)
  const a = arrays.find((v) => v.name === variable)
  if (!a) throw new Error(`no ${variable} in the time-series store`)
  const dims = axes(a)
  const coord = (name?: string) => {
    const c = arrays.find((v) => v.name === name && v.dims.length === 1)
    if (!c) throw new Error(`no ${name} coordinate`)
    return c
  }
  const root = zarr.root(reader as any)
  const get = async (m: ArrayMeta, sel?: (number | null)[]) => {
    const array = await zarr.open.v3(root.resolve(m.path), { kind: 'array' })
    return zarr.get(array, sel)
  }
  const read = async (m: ArrayMeta) => (await get(m)).data as ArrayLike<number>
  const [lats, lons, inits] = await Promise.all([
    read(coord(dims.lat)),
    read(coord(dims.lon)),
    dims.init ? coordLabels(reader, coord(dims.init)) : undefined,
  ])
  // The map's init time, by value: the virtual and native stores can hold different init times.
  const ii = inits?.indexOf(init ?? '') ?? -1
  if (inits && ii < 0)
    throw new Error(
      `init time ${init} is not in the time-series store, which runs from ${inits[0]} to ${inits.at(-1)}`,
    )
  const iy = nearestIndex(lats, lat)
  const ix = nearestIndex(lons, gridLon(lons, lon))
  const at = a.dims.map((d) =>
    d === dims.lat ? iy : d === dims.lon ? ix : d === dims.init ? ii : null,
  )
  const [raw, labels] = await Promise.all([
    get(a, at),
    coordLabels(reader, coord(dims.time)),
  ])
  const values = decodeCF(
    raw.data as ArrayLike<number>,
    a.attrs,
    fillValue(a.attrs?.['_FillValue']),
  )
  const kept = a.dims.filter((_, k) => at[k] === null)
  const lines = memberLines(values, raw.shape, kept.indexOf(dims.time!))
  return {
    labels,
    values: lines.length > 1 ? lineMean(lines) : lines[0],
    members: lines.length > 1 ? lines : undefined,
    init: dims.init && init,
    lat: Number(lats[iy]),
    lon: Number(lons[ix]),
    dims,
  }
}

const round = (x: number) => String(Math.round(x * 1000) / 1000)

const snippet = (variable: string, s: Series, mode: Mode) => {
  const { lat, lon, time, init } = s.dims
  const by = `point.groupby('${time}.month')`
  return [
    pyCall(`point = ts['${variable}'].sel`, [
      ...(init ? [`${init}='${s.init}'`] : []),
      `${lat}=${round(s.lat)}`,
      `${lon}=${round(s.lon)}`,
      "method='nearest'",
    ]),
    s.members
      ? `point.plot.line(x='${time}', add_legend=False)`
      : mode === 'cycle'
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
  members = [],
  ticks,
  cursor,
  zero,
  onSeek,
  label,
}: {
  ys: number[]
  members?: number[][]
  ticks: { i: number; label: string }[]
  cursor?: number
  zero: boolean
  onSeek?: (i: number) => void
  label: string
}) => {
  const finite = [ys, ...members].flat().filter(Number.isFinite)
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
      {members.map((m, k) => (
        <path
          key={k}
          d={path(m, x, y)}
          fill='none'
          strokeWidth={0.8}
          opacity={0.35}
          sx={{ stroke: 'secondary' }}
        />
      ))}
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
  /** The map's init time, for forecasts: the series runs along lead time from it. */
  init?: string
  units?: string
  /** Where the data is from, one line each, for the top of the CSV. */
  about?: string[]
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
  init,
  units,
  about = [],
  cursor,
  onSeek,
}: PointSeriesProps) => {
  const [series, setSeries] = useState<Series>()
  const [error, setError] = useState<string>()
  const [mode, setMode] = useState<Mode>('series')

  useEffect(() => {
    let stale = false
    loadSeries(url, variable, lat, lon, init)
      .then((s) => !stale && setSeries(s))
      .catch((e: Error) => !stale && setError(e.message))
    return () => {
      stale = true
    }
  }, [url, variable, lat, lon, init])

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

  if (
    ![...series.values, ...(series.members ?? []).flat()].some(Number.isFinite)
  )
    return (
      <p sx={{ m: 0, fontSize: 1, color: 'secondary' }}>
        No data at this point: it is masked (for example land, ice or outside
        the grid) for the whole record.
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
    const { members } = series
    const csv = toCsv(
      [
        series.dims.time ?? 'time',
        ...(members ? members.map((_, k) => `${variable}_${k}`) : [variable]),
      ],
      series.labels,
      members ?? [series.values],
      [
        ...about,
        `Variable: ${variable}${units ? ` (${units})` : ''}`,
        `Grid cell: ${round(series.lat)}, ${round(series.lon)} (latitude, longitude)`,
        ...(series.init ? [`Initialized: ${series.init}`] : []),
        `Downloaded: ${new Date().toISOString().slice(0, 10)}`,
        "Read with: pandas.read_csv(path, comment='#')",
      ],
    )
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
    a.download = `${variable}_${round(series.lat)}_${round(series.lon)}.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <div
      sx={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gap: 2,
      }}
    >
      <div
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0 16px',
          alignItems: 'center',
        }}
      >
        {dated && (
          <div sx={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px' }}>
            {(Object.keys(MODES) as Mode[]).map((m) => (
              <ToggleTag
                key={m}
                pressed={mode === m}
                onClick={() => setMode(m)}
              >
                {MODES[m]}
              </ToggleTag>
            ))}
          </div>
        )}
        {series.members && (
          <span sx={{ fontSize: 0, color: 'secondary' }}>
            {series.members.length} members, mean in bold
          </span>
        )}
        <Button
          type='button'
          onClick={download}
          suffix={<Down />}
          sx={{ ...buttonSx, ml: 'auto' }}
        >
          Download CSV
        </Button>
      </div>
      <Chart
        ys={ys}
        members={mode === 'series' ? series.members : undefined}
        ticks={ticks}
        cursor={at}
        zero={mode === 'anomaly'}
        onSeek={mode === 'cycle' ? undefined : onSeek}
        label={`${MODES[mode]} of ${variable} at ${round(series.lat)}, ${round(series.lon)}`}
      />
      <div
        sx={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr)',
          gap: 1,
          mt: 4,
        }}
      >
        <span sx={labelSx}>Load this time series in xarray</span>
        <CodeBlock code={snippet(variable, series, mode)} />
      </div>
    </div>
  )
}
