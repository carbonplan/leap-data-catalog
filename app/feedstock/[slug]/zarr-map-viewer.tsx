/** @jsxImportSource theme-ui */
'use client'
import { ExternalLink } from '@/components/external-link'
import {
  buttonSx,
  headingSx,
  selectInnerSx,
  selectSx,
} from '@/components/styles'
import { ToggleTag } from '@/components/toggle-tag'
import { theme } from '@/styles/theme'
import { Cube, Feedstock } from '@/types/types'
import { framesAhead, latestOnly } from '@/utils/frames'
import {
  COLORMAP_NAMES,
  colormapName,
  type ColormapName,
  colorsOf,
  colorRange,
  dataRange,
  mapBounds,
  rainRange,
  sampleBox,
  viewDiagonal,
} from '@/utils/map'
import type { MapView } from '@/utils/snippet'
import {
  arraysFromStore,
  coordLabels,
  withFillValues,
  type ArrayMeta,
} from '@/utils/store-schema'
import { useDark } from '@/utils/use-dark'
import { Button, Colorbar, Select } from '@carbonplan/components'
import { Right, X as Close } from '@carbonplan/icons'
import 'maplibre-gl/dist/maplibre-gl.css'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Flex, Slider, Text } from 'theme-ui'
import { PointSeries, seriesStatus, type SeriesStatus } from './point-series'

const LAT = new Set(['lat', 'latitude', 'ylat'])
const LON = new Set(['lon', 'longitude', 'xlon'])
// Projected grids (casm: EASE-Grid 2.0) use x/y; the layer reads their CRS from the store's proj: attrs.
const Y = new Set([...LAT, 'y'])
const X = new Set([...LON, 'x'])
// Opened first when a store has one: forecast stores list averaged fields first, which have no chunk at lead 0.
const DEFAULT_VARIABLES = [
  'temperature_2m',
  'total_precipitation_3_hour_surface',
  'tas',
]
const isSpatial = (d: string) => Y.has(d) || X.has(d)

// 2-D lat/lon coordinate arrays (corrdiff: on y, x) are not data to draw.
const renderable = (v: ArrayMeta) =>
  !LAT.has(v.name) &&
  !LON.has(v.name) &&
  v.dims.some((d) => Y.has(d)) &&
  v.dims.some((d) => X.has(d))

function defaultClim(v: ArrayMeta): [number, number] {
  const a = v.attrs ?? {}
  const range = [a['actual_range'], a['valid_range']].find(Array.isArray) ?? []
  const lo = a['valid_min'] ?? range[0]
  const hi = a['valid_max'] ?? range[1]
  if (lo != null && hi != null) return [Number(lo), Number(hi)]
  return [0, 1]
}

const boxSx = {
  px: '10px',
  bg: 'background',
  border: '1px solid',
  borderColor: 'line',
} as const
const overlaySx = { ...boxSx, position: 'absolute' } as const
const readoutSx = { ...boxSx, py: 1, fontSize: 0 } as const

const variableOption = (v: ArrayMeta) => (
  <option key={v.path} value={v.path}>
    {v.name}
  </option>
)

// The picked cell: a solid dot like the handle of CarbonPlan's map region picker, with a thin background edge to show on any colormap.
const dot = () => {
  const el = document.createElement('div')
  Object.assign(el.style, {
    width: '12px',
    height: '12px',
    borderRadius: '50%',
    background: 'var(--theme-ui-colors-text, #1b1e23)',
    boxShadow: '0 0 0 1.5px var(--theme-ui-colors-background, #fff)',
    pointerEvents: 'none',
  })
  return el
}

const fmtCoord = (lat: number, lng: number) =>
  `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lng).toFixed(2)}°${lng >= 0 ? 'E' : 'W'}`

const fmtVal = (x: number) =>
  x !== 0 && (Math.abs(x) >= 10000 || Math.abs(x) < 0.01)
    ? x.toExponential(2)
    : x.toFixed(2)

// A grid larger than this is sampled around its centre to find the colour range.
const MAX_CELLS = 2_000_000

// Frames read ahead of the slider, fewer on grids whose frames would push each other out of the layer's 256 MB chunk cache.
const MAX_AHEAD = 4
const MAX_AHEAD_CELLS = 16_000_000
// Warmed frames remembered, so that reading ahead does not repeat the last steps' reads.
const MAX_WARMED = 16
const PLAY_INTERVAL_MS = 200
// A wait shorter than this is not announced: a cached frame takes a moment too, and the message would flash at every step.
const LOADING_DELAY_MS = 400

const gridCells = (v: ArrayMeta) =>
  v.dims.reduce((n, d, i) => (isSpatial(d) ? n * v.shape[i] : n), 1)

type Selection = Record<string, number>

async function layerRange(
  layer: any,
  variable: ArrayMeta,
  bounds: ReturnType<typeof mapBounds>,
  key: string,
) {
  const cells = gridCells(variable)
  const result = await layer.queryData(
    { type: 'Polygon', coordinates: [sampleBox(bounds, cells, MAX_CELLS)] },
    undefined,
    { includeSpatialCoordinates: false },
  )
  const values = result[key] as number[]
  return colormapName(variable.name) === 'cmo.rain'
    ? rainRange(values)
    : dataRange(values)
}

// Precipitation below 1% of the colour range is drawn as the basemap: a near-white "dry" fill reads as data.
// Keep in step with render() in scripts/build_thumbnails.py.
const dryMask = (band: string) =>
  /^[A-Za-z_]\w*$/.test(band)
    ? `
  if (isnan(${band}) || ${band} < clim.x + 0.01 * (clim.y - clim.x)) {
    discard;
  }
  float rescaled = clamp((${band} - clim.x) / (clim.y - clim.x), 0.0, 1.0);
  vec4 c = texture(colormap, vec2(rescaled, 0.5));
  fragColor = vec4(c.rgb * opacity, opacity);
`
    : undefined

// CarbonPlan's shared Protomaps basemap. Each tile has only the detail its zoom needs.
const BASEMAP =
  'pmtiles://https://carbonplan-maps.s3.us-west-2.amazonaws.com/basemaps/pmtiles/global.pmtiles'
// Basemap polygons drawn over the data in the background colour.
const MASKS = {
  land: { 'source-layer': 'earth' },
  ocean: { 'source-layer': 'water', filter: ['==', 'kind', 'ocean'] },
} as const
type Mask = keyof typeof MASKS
// The page background of each colour mode, so the map follows the site's light/dark toggle.
const BG = {
  light: String(theme.colors!.background),
  dark: String((theme.colors!.modes as any).dark.background),
}

// The store seen from inside one of its groups: zarr-layer looks for lat/lon at the root, not beside the variable.
const rootedAt = (store: any, group: string) =>
  new Proxy(store, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target)
      if (prop !== 'get' && prop !== 'getRange')
        return typeof value === 'function' ? value.bind(target) : value
      return (key: string, ...rest: unknown[]) =>
        value.call(target, `/${group}${key}`, ...rest)
    },
  })

// Virtual dynamical.org stores point at GRIB messages; the WASM decoder loads only for them.
// shortcut: gribberish 1.11 reads zarrita 0.5's `meta.data_type`; zarrita 0.7 passes `dataType`. Drop once upstream reads both.
const registerGrib = (registry: Map<string, () => Promise<unknown>>) =>
  registry.set('gribberish', async () => {
    const { GribberishCodec } = await import('@mattnucc/gribberish/zarr')
    return {
      fromConfig: (config: any, meta: any) =>
        GribberishCodec.fromConfig(config, {
          ...meta,
          data_type: meta.data_type ?? meta.dataType,
        }),
    }
  })

interface Cell {
  v: number
  lng: number
  lat: number
}

interface ZarrMapViewerProps {
  url: string
  virtual?: boolean
  /** Group inside the store that holds this dataset's arrays (ceres-ebaf). */
  group?: string
  bbox: Feedstock['bbox']
  /** Mask shown when the map opens. */
  mask?: Feedstock['mask']
  /** The catalog's units; some stores have none. */
  variables?: Cube['cube:variables']
  /** Called with the variable, selection and visible area as they change. */
  onView?: (view: MapView) => void
  /** URL of the same data chunked along time, for the series at a picked point. */
  timeseries?: string
  /** Another store of this dataset that has a time-series copy, offered when this one has none. */
  /** Where the data is from, for the top of a CSV download. */
  about?: string[]
  seriesStore?: { name: string; open: () => void }
}

export const ZarrMapViewer: React.FC<ZarrMapViewerProps> = ({
  url,
  virtual,
  group,
  bbox,
  mask: defaultMask,
  variables,
  onView,
  timeseries,
  about,
  seriesStore,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<any>(null)
  const layerRef = useRef<any>(null)
  const storeRef = useRef<any>(null)
  const bboxRef = useRef(bbox)
  const bg = BG[useDark() ? 'dark' : 'light']
  const bgRef = useRef(bg)
  const layerClassRef = useRef<any>(null)
  const proj4Ref = useRef<any>(null)
  // A pyramid's levels are groups 0..N; the layer takes the bare variable name and picks the level per zoom.
  const pyramidRef = useRef(false)
  // Colour ranges precomputed at migration (2/98 percentiles), in the root's `zarr-layer` attrs.
  const hintsRef = useRef<Record<string, { clim?: [number, number] }>>({})

  // CRS of a dynamical.org store's x/y grid; its variables have no `grid_mapping` for the layer to follow.
  const crsWktRef = useRef<string | undefined>(undefined)

  const [arrays, setArrays] = useState<ArrayMeta[]>([])
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState('Loading...')
  const [slow, setSlow] = useState(false)
  const [mapReady, setMapReady] = useState(false)
  const [storeReady, setStoreReady] = useState(false)
  const [variable, setVariable] = useState('')
  const [clim, setClim] = useState<[number, number]>([0, 1])
  const [sel, setSel] = useState<Selection>({})
  // The selection on the map; `sel` runs ahead of it while a frame loads.
  const [shown, setShown] = useState<Selection>({})
  const showRef = useRef<((target: Selection) => Promise<void>) | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  // Read ahead only while playing: scrubbing jumps, and prefetches would compete with the frame asked for.
  const playingRef = useRef(playing)
  useEffect(() => {
    playingRef.current = playing
  }, [playing])
  const [globe, setGlobe] = useState(false)
  const [mask, setMask] = useState<Mask | null>(defaultMask ?? null)
  // A colormap picked by hand; null is the variable's own.
  const [cmap, setCmap] = useState<ColormapName | null>(null)
  const [labels, setLabels] = useState<Record<string, string[]>>({})
  const [bounds, setBounds] = useState<MapView['bounds']>()
  // Hover shows the value under the pointer; a click picks a cell and loads its series.
  const [hover, setHover] = useState<{
    lng: number
    lat: number
    v: number
  } | null>(null)
  const [pick, setPick] = useState<{ lng: number; lat: number } | null>(null)
  // The picked grid cell: its centre and its value at the time step on the map.
  const [cell, setCell] = useState<Cell>()
  const [seriesByVar, setSeriesByVar] = useState<Record<string, SeriesStatus>>(
    {},
  )
  const queryRef = useRef<
    | ((
        lng: number,
        lat: number,
        finest?: boolean,
      ) => Promise<Cell | undefined>)
    | null
  >(null)
  const markerRef = useRef<any>(null)
  const selRef = useRef<Selection>({})
  // A range the viewer sets by hand is kept until the variable changes.
  const climTouched = useRef(false)

  const renderables = useMemo(() => arrays.filter(renderable), [arrays])
  const current = renderables.find((v) => v.path === variable)
  const colors = colorsOf(cmap ?? colormapName(current?.name ?? ''))

  // A new variable resets clim and the non-spatial selectors. Forecasts open on the latest init time:
  // the one their native time-series store is sure to hold too.
  const selectVariable = useCallback((v: ArrayMeta) => {
    setVariable(v.path)
    setCmap(null)
    climTouched.current = false
    setPlaying(null)
    setClim(
      colorRange(v.name, hintsRef.current[v.name]?.clim ?? defaultClim(v)),
    )
    setSel(
      Object.fromEntries(
        v.dims
          .filter((d) => !isSpatial(d))
          .map((d) => [
            d,
            d === 'init_time' ? v.shape[v.dims.indexOf(d)] - 1 : 0,
          ]),
      ),
    )
  }, [])

  // Mount the map and open the store.
  useEffect(() => {
    if (!containerRef.current) return
    let cancelled = false
    const ac = new AbortController()
    let ro: ResizeObserver | undefined

    ;(async () => {
      try {
        const mod: any = await import('maplibre-gl')
        const maplibregl = mod.default ?? mod
        // maplibre 6 looks for its worker next to its own file, which the bundler moves.
        maplibregl.setWorkerUrl(
          new URL('maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url)
            .href,
        )
        const { Protocol } = await import('pmtiles')
        if (cancelled || !containerRef.current) return
        maplibregl.addProtocol('pmtiles', new Protocol().tile)
        const map = new maplibregl.Map({
          container: containerRef.current,
          style: {
            version: 8,
            sources: {},
            layers: [
              {
                id: 'bg',
                type: 'background',
                paint: { 'background-color': bgRef.current },
              },
            ],
          },
          bounds: mapBounds(bboxRef.current),
          fitBoundsOptions: { padding: 12 },
          renderWorldCopies: false,
          attributionControl: false,
        })
        mapRef.current = map
        map.addControl(
          new maplibregl.NavigationControl({ showCompass: false }),
          'top-right',
        )
        ro = new ResizeObserver(() => map.resize())
        ro.observe(containerRef.current)
        map.on('load', () => {
          if (cancelled) return
          map.addSource('basemap', { type: 'vector', url: BASEMAP })
          map.addLayer({
            id: 'coast',
            type: 'line',
            source: 'basemap',
            'source-layer': 'water',
            filter: ['==', '$type', 'Polygon'],
            paint: { 'line-color': '#808080', 'line-width': 0.8 },
          })
          setMapReady(true)
        })
        const readBounds = () =>
          setBounds(map.getBounds().toArray().flat() as MapView['bounds'])
        map.on('load', readBounds)
        map.on('moveend', readBounds)

        // Hover queries run one at a time; only the newest pointer position waits.
        let next: { lng: number; lat: number } | null = null
        let busy = false
        let inside = false
        map.on('mousemove', (e: any) => {
          inside = true
          next = { lng: e.lngLat.lng, lat: e.lngLat.lat }
          if (busy) return
          busy = true
          void (async () => {
            while (next) {
              const at = next
              next = null
              const v = (
                await queryRef.current?.(at.lng, at.lat).catch(() => undefined)
              )?.v
              if (cancelled) return
              setHover(
                inside && v !== undefined && Number.isFinite(v)
                  ? { ...at, v }
                  : null,
              )
            }
            busy = false
          })()
        })
        map.on('mouseout', () => {
          inside = false
          next = null
          setHover(null)
        })
        map.on('click', (e: any) => {
          const { lng, lat } = e.lngLat
          markerRef.current?.remove()
          markerRef.current = new maplibregl.Marker({ element: dot() })
            .setLngLat([lng, lat])
            .addTo(map)
          setCell(undefined)
          setPick({ lng, lat })
        })

        // Load the layer class here too, so layers are built synchronously with current state.
        const [{ IcechunkStore }, { ZarrLayer, codecRegistry }, proj4] =
          await Promise.all([
            import('icechunk-js'),
            import('@carbonplan/zarr-layer'),
            import('proj4'),
          ])
        // proj4 cannot parse the WKT2 that casm's store declares; a registered code resolves its proj:code instead.
        proj4.default.defs(
          'EPSG:6933',
          '+proj=cea +lat_ts=30 +lon_0=0 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs +type=crs',
        )
        if (virtual) registerGrib(codecRegistry)
        const store = await IcechunkStore.open(url, {
          signal: ac.signal,
        })
        if (cancelled) return
        storeRef.current = withFillValues(store)
        layerClassRef.current = ZarrLayer
        proj4Ref.current = proj4.default
        // A pyramid's level group ('0') has no hints of its own: they sit on the root.
        const hints = (path: string) =>
          (store.getMetadata(path) as any)?.attributes?.['zarr-layer']
        hintsRef.current = (group && hints(`/${group}`)) ?? hints('/') ?? {}
        // Virtual stores only: casm has a spatial_ref too, with WKT2 that proj4 cannot parse.
        const wkt = virtual
          ? (store.getMetadata('/spatial_ref') as any)?.attributes?.crs_wkt
          : undefined
        // WeatherNext names its degree axes x/y; the layer reads those as EPSG:4326 when given no projection.
        crsWktRef.current = wkt?.startsWith('PROJ') ? wkt : undefined
        const all = arraysFromStore(store).filter(
          (v) => !group || v.path.startsWith(`${group}/`),
        )
        pyramidRef.current = all.some((v) => v.path.startsWith('0/'))
        const found = pyramidRef.current
          ? all.filter((v) => v.path.startsWith('0/'))
          : all
        const drawable = found.filter(renderable)
        const first =
          DEFAULT_VARIABLES.map((n) => drawable.find((v) => v.name === n)).find(
            Boolean,
          ) ?? drawable[0]
        setArrays(found)
        if (first) selectVariable(first)
        setStoreReady(true)
        setStatus('')

        // Dimensions without a readable coordinate keep their index.
        const used = new Set(found.filter(renderable).flatMap((v) => v.dims))
        for (const coord of found) {
          // Longitudes are read for the snippet: whether they run -180 to 180 or 0 to 360.
          if (!used.has(coord.name)) continue
          if (isSpatial(coord.name) && !LON.has(coord.name)) continue
          if (coord.dims.length !== 1 || coord.dims[0] !== coord.name) continue
          coordLabels(store, coord)
            .then((l) => {
              if (!cancelled) setLabels((all) => ({ ...all, [coord.name]: l }))
            })
            .catch((e) => console.warn(`no labels for ${coord.name}`, e))
        }
      } catch (e) {
        if (cancelled || (e as Error).name === 'AbortError') return
        setError((e as Error).message ?? String(e))
      }
    })()

    return () => {
      cancelled = true
      ac.abort()
      ro?.disconnect()
      layerRef.current = null
      showRef.current = null
      setMapReady(false)
      setStoreReady(false)
      mapRef.current?.remove?.()
      mapRef.current = null
      storeRef.current = null
    }
  }, [url, virtual, group, selectVariable])

  // (Re)create the layer when the variable changes.
  useEffect(() => {
    if (!mapReady || !storeReady || !current) return
    const map = mapRef.current
    let stale = false
    const ac = new AbortController()
    const warmed = new Map<string, Promise<unknown>>()
    const forget = () => warmed.clear()
    // Pyramids and grouped stores take the bare name; the layer resolves levels or reads from the group.
    const layerVar = pyramidRef.current || group ? current.name : current.path
    try {
      if (map.getLayer('zarr')) map.removeLayer('zarr')
      const layer = new layerClassRef.current({
        id: 'zarr',
        // A pyramid is opened at its root, where the layer finds its levels, even when the catalog names group 0.
        store:
          group && !pyramidRef.current
            ? rootedAt(storeRef.current, group)
            : storeRef.current,
        variable: layerVar,
        zarrVersion: 3,
        colormap: colors,
        clim,
        selector: toSelector(sel),
        customFrag:
          colormapName(current.name) === 'cmo.rain'
            ? dryMask(layerVar)
            : undefined,
        ...(current.dims.some((d) => LAT.has(d))
          ? {
              crs: 'EPSG:4326',
              spatialDimensions: {
                lat: current.dims.find((d) => LAT.has(d)),
                lon: current.dims.find((d) => LON.has(d)),
              },
            }
          : { proj4: crsWktRef.current }),
        onLoadingStateChange: (s: { loading: boolean; error?: Error | null }) =>
          setStatus(
            s.error
              ? `Error: ${s.error.message}`
              : s.loading
                ? 'Loading...'
                : '',
          ),
      })
      // Below any mask, which hides data, and below the coastline.
      const below =
        map
          .getStyle()
          .layers.find((l: { id: string }) => l.id.startsWith('mask-'))?.id ??
        'coast'
      map.addLayer(layer, below)
      layerRef.current = layer
      queryRef.current = async (lng, lat, finest) => {
        const result = await layer.queryData(
          { type: 'Point', coordinates: [lng, lat] },
          toSelector(selRef.current),
          {
            signal: ac.signal,
            level: finest ? 'finest' : 'current',
          },
        )
        const v = (result[layerVar] as number[] | undefined)?.[0]
        if (v === undefined) return undefined
        const [y, x] = result.dimensions
          .slice(-2)
          .map((d: string) => result.coordinates[d][0])
        // The cell's centre is in the store's CRS, resolved by the layer (private fields, so the point asked for is the fallback).
        const { zarrStore } = layer
        const crs =
          zarrStore?.proj4 ?? layer.proj4 ?? zarrStore?.crs ?? layer.crs
        const [east, north] = crs
          ? proj4Ref.current(crs).inverse([x, y])
          : [lng, lat]
        // 0 to 360 longitudes go back to the side of the world that was asked for.
        return {
          v,
          lng: east - 360 * Math.round((east - lng) / 360),
          lat: north,
        }
      }
      const ahead = pyramidRef.current
        ? MAX_AHEAD
        : Math.min(MAX_AHEAD, Math.floor(MAX_AHEAD_CELLS / gridCells(current)))

      // Loads a frame into the layer's chunk cache. A failure is left for the layer to report when it draws the frame.
      const warm = async (target: Selection) => {
        const key = JSON.stringify(target)
        const ring = viewDiagonal(
          map.getBounds().toArray(),
          mapBounds(bboxRef.current),
        )
        if (ahead === 0 || !ring) return
        const frame =
          warmed.get(key) ??
          layer
            .queryData(
              { type: 'Polygon', coordinates: [ring] },
              toSelector(target),
              { signal: ac.signal, includeSpatialCoordinates: false },
            )
            .catch(() => warmed.delete(key))
        warmed.delete(key)
        warmed.set(key, frame)
        if (warmed.size > MAX_WARMED) warmed.delete(warmed.keys().next().value!)
        return frame
      }

      // setSelector cancels the frame being loaded, so targets are shown one at a time and only the newest waits.
      // A frame already being read ahead is awaited rather than fetched twice.
      let last = sel
      const pending = (target: Selection) =>
        warmed.get(JSON.stringify(target)) ?? Promise.resolve()
      showRef.current = latestOnly(pending, async (target) => {
        if (stale) return
        try {
          await layer.setSelector(toSelector(target))
        } catch (e) {
          if (!stale) setStatus(`Error: ${(e as Error).message}`)
        }
        if (stale) return
        setShown(target)
        if (!playingRef.current) {
          last = target
          return
        }
        for (const d of Object.keys(target))
          for (const i of framesAhead(
            last[d],
            target[d],
            current.shape[current.dims.indexOf(d)],
            ahead,
          ))
            warm({ ...target, [d]: i })
        last = target
      })
      map.on('moveend', forget)
      if (!hintsRef.current[current.name]?.clim)
        layerRange(layer, current, mapBounds(bboxRef.current), layerVar)
          .then((range) => {
            if (range && !stale && !climTouched.current)
              setClim(colorRange(current.name, range))
          })
          .catch((e: Error) => {
            if (!stale) console.warn('no data range', e)
          })
    } catch (e) {
      layerRef.current = null
      showRef.current = null
      // reports a failure of an external system (the map), not derived state
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStatus(`Error: ${(e as Error).message}`)
    }
    return () => {
      stale = true
      ac.abort()
      queryRef.current = null
      map.off('moveend', forget)
    }
    // clim and sel are applied live below; only a new variable rebuilds the layer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady, storeReady, current?.path])

  useEffect(() => {
    layerRef.current?.setClim(clim)
  }, [clim])
  useEffect(() => {
    layerRef.current?.setColormap(colors)
    // colors is a fresh array each render; cmap and the variable decide it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cmap])
  useEffect(() => {
    if (mapReady)
      mapRef.current?.setProjection({ type: globe ? 'globe' : 'mercator' })
  }, [mapReady, globe])
  useEffect(() => {
    const map = mapRef.current
    if (!mapReady || !map) return
    for (const kind of Object.keys(MASKS) as Mask[]) {
      const id = `mask-${kind}`
      if (kind === mask && !map.getLayer(id)) {
        map.addLayer(
          {
            id,
            type: 'fill',
            source: 'basemap',
            ...MASKS[kind],
            paint: { 'fill-color': bg },
          },
          'coast',
        )
      }
      if (map.getLayer(id))
        map.setLayoutProperty(
          id,
          'visibility',
          kind === mask ? 'visible' : 'none',
        )
    }
  }, [mapReady, mask, bg])
  useEffect(() => {
    bgRef.current = bg
    const map = mapRef.current
    if (!mapReady || !map) return
    map.setPaintProperty('bg', 'background-color', bg)
    for (const kind of Object.keys(MASKS))
      if (map.getLayer(`mask-${kind}`))
        map.setPaintProperty(`mask-${kind}`, 'fill-color', bg)
  }, [mapReady, bg])
  useEffect(() => {
    selRef.current = sel
    showRef.current?.(sel)
  }, [sel])
  // The picked cell, read at the time step on the map; the marker snaps to its centre.
  useEffect(() => {
    if (!pick) return
    let stale = false
    queryRef
      .current?.(pick.lng, pick.lat, true)
      .then((found) => {
        if (stale) return
        setCell(found)
        if (found) markerRef.current?.setLngLat([found.lng, found.lat])
      })
      .catch(() => !stale && setCell(undefined))
    return () => {
      stale = true
    }
  }, [pick, shown, current])
  useEffect(() => {
    if (!timeseries || !renderables.length) return
    let stale = false
    seriesStatus(
      timeseries,
      renderables.map((v) => v.name),
    )
      .then((s) => !stale && setSeriesByVar(s))
      .catch(() => !stale && setSeriesByVar({}))
    return () => {
      stale = true
    }
  }, [timeseries, renderables])
  const seriesState = current && seriesByVar[current.name]
  const seriesOk = seriesState && seriesState === 'ok'
  const hasSeries = (v: ArrayMeta) => seriesByVar[v.name] === 'ok'
  const groups = (
    [
      ['With time series', renderables.filter(hasSeries)],
      ['Map only', renderables.filter((v) => !hasSeries(v))],
    ] as const
  ).filter(([, vars]) => vars.length > 0)
  useEffect(() => {
    if (!current || !onView) return
    const lat = current.dims.find((d) => LAT.has(d))
    const lon = current.dims.find((d) => LON.has(d))
    const lons = lon ? labels[lon] : undefined
    const lonMax = lons && Math.max(Number(lons[0]), Number(lons.at(-1)))
    onView({
      variable: current.name,
      sel,
      labels: Object.fromEntries(
        Object.keys(sel).map((d) => [d, labels[d]?.[sel[d]]]),
      ),
      ...(lat && lon && { lat, lon, bounds, lonMax }),
    })
  }, [current, sel, labels, bounds, onView])

  // Advances once the last frame is on the map. The animation frame holds playback in a hidden tab.
  useEffect(() => {
    if (!playing || !current || shown !== sel) return
    const size = current.shape[current.dims.indexOf(playing)]
    let frame = 0
    const timer = setTimeout(() => {
      frame = requestAnimationFrame(() =>
        setSel((s) => ({ ...s, [playing]: (s[playing] + 1) % size })),
      )
    }, PLAY_INTERVAL_MS)
    return () => {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
  }, [playing, shown, sel, current])

  const extraDims = current?.dims.filter((d) => !isSpatial(d)) ?? []
  // The series' time axis lines up with the map's lead time (forecasts) or its only non-spatial dimension.
  const timeDim = extraDims.includes('lead_time')
    ? 'lead_time'
    : extraDims.length === 1
      ? extraDims[0]
      : undefined
  const initLabel = labels.init_time?.[sel.init_time]
  const clearPick = () => {
    markerRef.current?.remove()
    setPick(null)
  }
  const units = String(
    (current && variables?.[current.name]?.unit) ??
      current?.attrs?.['units'] ??
      '',
  )
  const unitsSuffix = units && units !== '1' ? ` ${units}` : ''
  const waiting = status === 'Loading...' || (!!current && shown !== sel)
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => setSlow(true), LOADING_DELAY_MS)
    return () => {
      clearTimeout(timer)
      setSlow(false)
    }
  }, [waiting])
  const loading = waiting ? (slow ? 'Loading...' : '') : status
  const prompt =
    !current || pick
      ? ''
      : seriesOk
        ? 'Click the map for a time series'
        : 'Click the map for a value'
  const hint = loading || prompt
  const reset = () => {
    mapRef.current?.fitBounds(mapBounds(bboxRef.current), { padding: 12 })
    clearPick()
    setCmap(null)
  }

  if (error) {
    return (
      <Box sx={{ fontSize: 1, color: 'red' }}>
        The map could not be loaded: {error}
      </Box>
    )
  }

  return (
    <Box data-testid='zarr-map-viewer'>
      <Box
        sx={{
          position: 'relative',
          width: '100%',
          height: [300, 380, 440, 440],
          overflow: 'hidden',
          border: '1px solid',
          borderColor: 'line',
        }}
      >
        <Box
          ref={containerRef}
          sx={{
            width: '100%',
            height: '100%',
            // A crosshair marks the exact cell; dragging keeps MapLibre's grabbing hand.
            '.maplibregl-canvas-container.maplibregl-interactive:not(:active)':
              { cursor: 'crosshair' },
          }}
        />
        {current && (
          <Flex
            sx={{
              ...overlaySx,
              top: 2,
              left: 2,
              // Clear of the zoom buttons.
              maxWidth: 'calc(100% - 64px)',
              flexWrap: 'wrap',
              gap: '0 14px',
            }}
          >
            <ToggleTag pressed={globe} onClick={() => setGlobe(!globe)}>
              Globe
            </ToggleTag>
            {(Object.keys(MASKS) as Mask[]).map((kind) => (
              <ToggleTag
                key={kind}
                pressed={mask === kind}
                onClick={() => setMask(mask === kind ? null : kind)}
              >
                Hide {kind}
              </ToggleTag>
            ))}
            <Button
              type='button'
              onClick={reset}
              sx={{ ...buttonSx, py: '6px' }}
            >
              Reset
            </Button>
          </Flex>
        )}
        <Flex
          sx={{
            position: 'absolute',
            bottom: 2,
            left: 2,
            right: 2,
            gap: 1,
            flexWrap: 'wrap-reverse',
            justifyContent: 'space-between',
            pointerEvents: 'none',
          }}
        >
          {hint && <Text sx={readoutSx}>{hint}</Text>}
          {hover && (
            <Text sx={{ ...readoutSx, ml: 'auto', fontFamily: 'mono' }}>
              {fmtCoord(hover.lat, hover.lng)} · {fmtVal(hover.v)}
              {unitsSuffix}
            </Text>
          )}
        </Flex>
      </Box>

      <Text
        as='p'
        sx={{
          m: 0,
          mt: 1,
          fontSize: 0,
          color: 'secondary',
          textAlign: 'right',
        }}
      >
        Outlines:{' '}
        <ExternalLink href='https://www.openstreetmap.org/copyright'>
          © OpenStreetMap
        </ExternalLink>
        , <ExternalLink href='https://protomaps.com'>Protomaps</ExternalLink>
      </Text>

      <Flex
        sx={{ gap: '4px 16px', mt: 2, alignItems: 'center', flexWrap: 'wrap' }}
      >
        {renderables.length > 0 && (
          <Select
            size='xs'
            aria-label='Variable'
            title={current && variables?.[current.name]?.long_name}
            value={variable}
            onChange={(e) =>
              selectVariable(
                renderables.find((v) => v.path === e.target.value)!,
              )
            }
            // native select sizes to its longest option; cap very long names
            sx={{ ...selectSx, maxWidth: ['100%', 360] }}
            sxSelect={selectInnerSx}
          >
            {groups.map(([label, vars]) =>
              groups.length > 1 ? (
                <optgroup key={label} label={label}>
                  {vars.map(variableOption)}
                </optgroup>
              ) : (
                vars.map(variableOption)
              ),
            )}
          </Select>
        )}
        {current && (
          <Select
            size='xs'
            aria-label='Colormap'
            value={cmap ?? colormapName(current.name)}
            onChange={(e) => setCmap(e.target.value as ColormapName)}
            sx={selectSx}
            sxSelect={selectInnerSx}
          >
            {COLORMAP_NAMES.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
        )}
        {current && (
          <Colorbar
            horizontal
            colormap={colors}
            clim={clim}
            setClim={(next: React.SetStateAction<[number, number]>) => {
              climTouched.current = true
              setClim(next)
            }}
            setClimStep={Math.max(
              (Math.abs(clim[1] - clim[0]) || 1) / 200,
              1e-6,
            )}
            format={(d: number | string) => fmtVal(Number(d))}
            width={140}
            sx={{ mt: '2px' }}
          />
        )}
        {/* Colorbar draws units only beside a label, which would repeat the variable name. */}
        {units && units !== '1' && (
          <Text sx={{ fontSize: 0, fontFamily: 'mono' }}>{units}</Text>
        )}
      </Flex>

      {extraDims.length > 0 && (
        <div
          sx={{
            display: 'grid',
            gridTemplateColumns:
              'repeat(auto-fit, minmax(min(100%, 340px), 1fr))',
            gap: '0 24px',
            mt: 1,
          }}
        >
          {extraDims.map((d) => {
            const size = current!.shape[current!.dims.indexOf(d)] ?? 1
            const said = (i: number) => labels[d]?.[i] ?? `${i} / ${size - 1}`
            // Room for the longest end, so the slider keeps its place while playing.
            const room = Math.max(said(0).length, said(size - 1).length)
            return (
              <Flex
                key={d}
                sx={{ flexWrap: 'wrap', alignItems: 'center', gap: '0 12px' }}
              >
                {size > 1 && (
                  <Button
                    type='button'
                    aria-label={`${playing === d ? 'Pause' : 'Play'} ${d}`}
                    onClick={() => setPlaying(playing === d ? null : d)}
                    sx={{ ...buttonSx, flex: 'none', width: 44 }}
                  >
                    {playing === d ? 'Pause' : 'Play'}
                  </Button>
                )}
                <Text sx={{ fontSize: 0, fontFamily: 'mono' }}>
                  <span sx={{ color: 'secondary' }}>{d} </span>
                  <span
                    sx={{ display: 'inline-block' }}
                    style={{ minWidth: `${room}ch` }}
                  >
                    {said(sel[d] ?? 0)}
                  </span>
                </Text>
                {size > 1 && (
                  <Slider
                    aria-label={d}
                    min={0}
                    max={size - 1}
                    step={1}
                    value={sel[d] ?? 0}
                    onChange={(e) => {
                      setPlaying(null)
                      setSel((s) => ({ ...s, [d]: Number(e.target.value) }))
                    }}
                    sx={{ flex: '1 1 110px', width: 'auto', color: 'text' }}
                  />
                )}
              </Flex>
            )
          })}
        </div>
      )}

      {pick && (
        <Box
          sx={{
            mt: 3,
            pt: 3,
            borderTop: '1px solid',
            borderColor: 'line',
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr)',
            gap: 0,
          }}
        >
          <Flex
            sx={{
              gap: 3,
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
            }}
          >
            <Box>
              <Text as='h3' sx={{ ...headingSx, fontSize: 3 }}>
                {seriesOk && timeseries ? 'Time series' : 'Value'}
              </Text>
              <Text as='div' sx={{ fontSize: 1 }}>
                {fmtCoord((cell ?? pick).lat, (cell ?? pick).lng)}
                {cell && Number.isFinite(cell.v)
                  ? ` · ${fmtVal(cell.v)}${unitsSuffix}`
                  : ''}
              </Text>
            </Box>
            <Flex
              sx={{ gap: '4px 16px', alignItems: 'center', flexWrap: 'wrap' }}
            >
              {!timeseries && seriesStore ? (
                <Button
                  type='button'
                  onClick={seriesStore.open}
                  suffix={<Right />}
                  sx={buttonSx}
                >
                  Time series: {seriesStore.name} store
                </Button>
              ) : seriesOk === false || !timeseries ? (
                <Text sx={{ fontSize: 0, color: 'secondary', maxWidth: 340 }}>
                  {seriesState === 'missing'
                    ? 'No time series for this variable.'
                    : timeseries
                      ? 'No fast time series for this variable yet.'
                      : 'No time series for this store yet.'}
                </Text>
              ) : null}
              <Button
                type='button'
                onClick={clearPick}
                suffix={<Close />}
                sx={buttonSx}
              >
                Clear
              </Button>
            </Flex>
          </Flex>
          {seriesOk && timeseries && current && (
            <PointSeries
              key={`${current.name}:${pick.lng}:${pick.lat}:${initLabel}`}
              url={timeseries}
              variable={current.name}
              lat={pick.lat}
              lon={pick.lng}
              init={initLabel}
              units={units && units !== '1' ? units : undefined}
              about={about}
              cursor={timeDim ? sel[timeDim] : undefined}
              onSeek={
                timeDim
                  ? (i) => {
                      setPlaying(null)
                      setSel((s) => ({ ...s, [timeDim]: i }))
                    }
                  : undefined
              }
            />
          )}
        </Box>
      )}
    </Box>
  )
}

function toSelector(sel: Record<string, number>) {
  return Object.fromEntries(
    Object.entries(sel).map(([d, i]) => [
      d,
      { selected: i, type: 'index' as const },
    ]),
  )
}
