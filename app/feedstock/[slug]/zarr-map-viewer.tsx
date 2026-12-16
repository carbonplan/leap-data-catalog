/** @jsxImportSource theme-ui */
'use client'
import { chipSx, controlSx, pressedSx } from '@/components/styles'
import { theme } from '@/styles/theme'
import { Cube, Feedstock } from '@/types/types'
import { framesAhead, latestOnly } from '@/utils/frames'
import {
  colormapFor,
  colormapName,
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
import { Colorbar } from '@carbonplan/components'
import 'maplibre-gl/dist/maplibre-gl.css'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Box, Button, Flex, Slider, Text } from 'theme-ui'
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

// The picked cell: a ring in the text colour with a background halo, readable on any colormap in either mode.
const ring = () => {
  const el = document.createElement('div')
  Object.assign(el.style, {
    width: '16px',
    height: '16px',
    borderRadius: '50%',
    border: '2px solid var(--theme-ui-colors-text, #1b1e23)',
    boxShadow:
      '0 0 0 2px var(--theme-ui-colors-background, #fff), inset 0 0 0 2px var(--theme-ui-colors-background, #fff)',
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

// Natural Earth 50m polygons drawn over the data in the background colour, loaded on first use.
const MASKS = {
  land: '/land-50m.geojson',
  ocean: '/ocean-50m.geojson',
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
  // A pyramid's levels are groups 0..N; the layer takes the bare variable name and picks the level per zoom.
  const pyramidRef = useRef(false)
  // Colour ranges precomputed at migration (2/98 percentiles), in the root's `zarr-layer` attrs.
  const hintsRef = useRef<Record<string, { clim?: [number, number] }>>({})

  // CRS of a dynamical.org store's x/y grid; its variables have no `grid_mapping` for the layer to follow.
  const crsWktRef = useRef<string | undefined>(undefined)

  const [arrays, setArrays] = useState<ArrayMeta[]>([])
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState('Loading...')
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
  const [labels, setLabels] = useState<Record<string, string[]>>({})
  const [bounds, setBounds] = useState<MapView['bounds']>()
  // Hover shows the value under the pointer; a click picks a cell, whose series loads only when asked for.
  const [hover, setHover] = useState<{
    x: number
    y: number
    lng: number
    lat: number
    v: number
    /** How far across the map the pointer is, 0 to 1. */
    across: number
  } | null>(null)
  const [pick, setPick] = useState<{ lng: number; lat: number } | null>(null)
  const [pickValue, setPickValue] = useState<number>()
  const [seriesOpen, setSeriesOpen] = useState(false)
  const [seriesByVar, setSeriesByVar] = useState<Record<string, SeriesStatus>>(
    {},
  )
  // Clicks open the time series unless turned off; a ref, for the click handler bound once at map load.
  const [autoSeries, setAutoSeries] = useState(true)
  const autoSeriesRef = useRef(true)
  const queryRef = useRef<
    | ((
        lng: number,
        lat: number,
        finest?: boolean,
      ) => Promise<number | undefined>)
    | null
  >(null)
  const markerRef = useRef<any>(null)
  const selRef = useRef<Selection>({})
  // A range the viewer sets by hand is kept until the variable changes.
  const climTouched = useRef(false)

  const renderables = useMemo(() => arrays.filter(renderable), [arrays])
  const current = renderables.find((v) => v.path === variable)

  // A new variable resets clim and the non-spatial selectors. Forecasts open on the latest init time:
  // the one their native time-series store is sure to hold too.
  const selectVariable = useCallback((v: ArrayMeta) => {
    setVariable(v.path)
    setSeriesOpen(false)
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
        if (cancelled || !containerRef.current) return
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
          map.addSource('coast', {
            type: 'geojson',
            data: '/coastline-110m.geojson',
          })
          map.addLayer({
            id: 'coast',
            type: 'line',
            source: 'coast',
            paint: { 'line-color': '#808080', 'line-width': 0.8 },
          })
          setMapReady(true)
        })
        const readBounds = () =>
          setBounds(map.getBounds().toArray().flat() as MapView['bounds'])
        map.on('load', readBounds)
        map.on('moveend', readBounds)

        // Hover queries run one at a time; only the newest pointer position waits.
        let next: { x: number; y: number; lng: number; lat: number } | null =
          null
        let busy = false
        let inside = false
        map.on('mousemove', (e: any) => {
          inside = true
          next = { ...e.point, ...e.lngLat }
          if (busy) return
          busy = true
          void (async () => {
            while (next) {
              const at = next
              next = null
              const v = await queryRef
                .current?.(at.lng, at.lat)
                .catch(() => undefined)
              if (cancelled) return
              const across = at.x / map.getContainer().clientWidth
              setHover(
                inside && v !== undefined && Number.isFinite(v)
                  ? { ...at, v, across }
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
          markerRef.current = new maplibregl.Marker({ element: ring() })
            .setLngLat([lng, lat])
            .addTo(map)
          setSeriesOpen(autoSeriesRef.current)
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
          if (!used.has(coord.name) || isSpatial(coord.name)) continue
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
        store: group ? rootedAt(storeRef.current, group) : storeRef.current,
        variable: layerVar,
        zarrVersion: 3,
        colormap: colormapFor(current.name),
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
            includeSpatialCoordinates: false,
            level: finest ? 'finest' : 'current',
          },
        )
        return (result[layerVar] as number[] | undefined)?.[0]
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
    if (mapReady)
      mapRef.current?.setProjection({ type: globe ? 'globe' : 'mercator' })
  }, [mapReady, globe])
  useEffect(() => {
    const map = mapRef.current
    if (!mapReady || !map) return
    for (const kind of Object.keys(MASKS) as Mask[]) {
      const id = `mask-${kind}`
      if (kind === mask && !map.getLayer(id)) {
        map.addSource(id, { type: 'geojson', data: MASKS[kind] })
        map.addLayer(
          { id, type: 'fill', source: id, paint: { 'fill-color': bg } },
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
  // The picked cell's value at the time step on the map.
  useEffect(() => {
    if (!pick) return
    let stale = false
    queryRef
      .current?.(pick.lng, pick.lat, true)
      .then((v) => !stale && setPickValue(v))
      .catch(() => !stale && setPickValue(undefined))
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
  useEffect(() => {
    if (!current || !onView) return
    const lat = current.dims.find((d) => LAT.has(d))
    const lon = current.dims.find((d) => LON.has(d))
    onView({
      variable: current.name,
      sel,
      labels: Object.fromEntries(
        Object.keys(sel).map((d) => [d, labels[d]?.[sel[d]]]),
      ),
      ...(lat && lon && { lat, lon, bounds }),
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
    setSeriesOpen(false)
  }
  const units = String(
    (current && variables?.[current.name]?.unit) ??
      current?.attrs?.['units'] ??
      '',
  )
  const unitsSuffix = units && units !== '1' ? ` ${units}` : ''
  const stepLabel = extraDims
    .map((d) => labels[d]?.[sel[d] ?? 0])
    .filter(Boolean)
    .join(', ')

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
          height: [300, 400, 480, 480],
          overflow: 'hidden',
          border: '1px solid',
          borderColor: 'line',
        }}
      >
        <Box ref={containerRef} sx={{ width: '100%', height: '100%' }} />
        {hover && (
          <Box
            sx={{
              position: 'absolute',
              width: 'max-content',
              maxWidth: '100%',
              pointerEvents: 'none',
              bg: 'text',
              color: 'background',
              px: 2,
              py: 1,
              fontFamily: 'mono',
              fontSize: 0,
            }}
            // Shifted left by the same share of its own width, so it never leaves the map.
            style={{
              left: hover.x,
              top: hover.y < 48 ? hover.y + 14 : hover.y - 10,
              transform: `translate(${-100 * hover.across}%, ${hover.y < 48 ? 0 : -100}%)`,
            }}
          >
            {fmtCoord(hover.lat, hover.lng)} · {fmtVal(hover.v)}
            {unitsSuffix}
            {timeseries &&
              seriesOk &&
              autoSeries &&
              !pick &&
              ' · click for time series'}
          </Box>
        )}
      </Box>

      <Flex sx={{ gap: 3, mt: 3, alignItems: 'center', flexWrap: 'wrap' }}>
        {renderables.length > 0 && (
          <select
            aria-label='Variable'
            value={variable}
            onChange={(e) =>
              selectVariable(
                renderables.find((v) => v.path === e.target.value)!,
              )
            }
            sx={{
              ...controlSx,
              // native select sizes to its longest option; cap very long names
              maxWidth: ['100%', 360],
            }}
          >
            {renderables.map((v) => {
              const label = variables?.[v.name]?.long_name
              return (
                <option key={v.path} value={v.path}>
                  {`${label ? `${v.name}: ${label}` : v.name}${seriesByVar[v.name] === 'ok' ? ' · time series' : ''}`}
                </option>
              )
            })}
          </select>
        )}
        {current && (
          <Colorbar
            horizontal
            colormap={colormapFor(current.name)}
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
        <Flex sx={{ gap: 2 }}>
          <Button
            type='button'
            aria-pressed={globe}
            onClick={() => setGlobe(!globe)}
            sx={{ ...chipSx, ...(globe && pressedSx) }}
          >
            Globe
          </Button>
          {(Object.keys(MASKS) as Mask[]).map((kind) => (
            <Button
              key={kind}
              type='button'
              aria-pressed={mask === kind}
              onClick={() => setMask(mask === kind ? null : kind)}
              sx={{ ...chipSx, ...(mask === kind && pressedSx) }}
            >
              Hide {kind}
            </Button>
          ))}
        </Flex>
        {/* Always laid out, so a wrapped status line showing and hiding each frame does not shift the page. */}
        <Text
          sx={{
            fontSize: 0,
            fontFamily: 'mono',
            color: 'secondary',
            visibility:
              status || (current && shown !== sel) ? 'visible' : 'hidden',
          }}
        >
          {status || 'Loading...'}
        </Text>
      </Flex>

      {extraDims.map((d) => {
        const size = current!.shape[current!.dims.indexOf(d)] ?? 1
        return (
          <Box key={d} sx={{ mt: 3, maxWidth: 320 }}>
            <Text
              sx={{
                fontSize: 0,
                fontFamily: 'mono',
                color: 'secondary',
                textTransform: 'uppercase',
                letterSpacing: 'mono',
              }}
            >
              {d}: {labels[d]?.[sel[d] ?? 0] ?? `${sel[d] ?? 0} / ${size - 1}`}
            </Text>
            <Flex sx={{ gap: 2, mt: 1, alignItems: 'center' }}>
              {size > 1 && (
                <Button
                  type='button'
                  aria-label={`${playing === d ? 'Pause' : 'Play'} ${d}`}
                  onClick={() => setPlaying(playing === d ? null : d)}
                  sx={{ ...chipSx, flex: 'none', width: 64 }}
                >
                  {playing === d ? 'Pause' : 'Play'}
                </Button>
              )}
              <Slider
                aria-label={d}
                min={0}
                max={Math.max(0, size - 1)}
                step={1}
                value={sel[d] ?? 0}
                onChange={(e) => {
                  setPlaying(null)
                  setSel((s) => ({ ...s, [d]: Number(e.target.value) }))
                }}
                sx={{ color: 'text' }}
              />
            </Flex>
          </Box>
        )
      })}

      {current && (!pick || seriesOk) && (
        <Flex sx={{ mt: 3, gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
          {!pick && (
            <Text sx={{ fontSize: 0, color: 'secondary' }}>
              {timeseries && seriesOk && autoSeries
                ? 'Click the map for the value at a point and its time series.'
                : !timeseries && seriesStore
                  ? `Click the map for the value at a point. Time series at a point are on the ${seriesStore.name} store.`
                  : 'Click the map for the value at a point.'}
            </Text>
          )}
          {timeseries && seriesOk && (
            <Button
              type='button'
              aria-pressed={autoSeries}
              onClick={() => {
                autoSeriesRef.current = !autoSeries
                setAutoSeries(!autoSeries)
              }}
              sx={{ ...chipSx, ...(autoSeries && pressedSx) }}
            >
              Time series on click
            </Button>
          )}
        </Flex>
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
            gap: 3,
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
              <Text as='div' sx={{ fontSize: 2 }}>
                {fmtCoord(pick.lat, pick.lng)}
                {pickValue !== undefined && Number.isFinite(pickValue)
                  ? ` · ${fmtVal(pickValue)}${unitsSuffix}`
                  : ''}
              </Text>
              <Text
                as='div'
                sx={{ fontSize: 0, fontFamily: 'mono', color: 'secondary' }}
              >
                {current?.name}
                {stepLabel && ` · ${stepLabel}`}
              </Text>
            </Box>
            <Flex sx={{ gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
              {seriesOk ? (
                <Button
                  type='button'
                  aria-pressed={seriesOpen}
                  onClick={() => setSeriesOpen(!seriesOpen)}
                  sx={{ ...chipSx, ...(seriesOpen && pressedSx) }}
                >
                  {seriesOpen ? 'Hide time series' : 'Show time series'}
                </Button>
              ) : !timeseries && seriesStore ? (
                <>
                  <Text sx={{ fontSize: 0, color: 'secondary', maxWidth: 280 }}>
                    Time series at a point are on the {seriesStore.name} store.
                  </Text>
                  <Button type='button' onClick={seriesStore.open} sx={chipSx}>
                    Switch to {seriesStore.name}
                  </Button>
                </>
              ) : seriesOk === false || !timeseries ? (
                <Text sx={{ fontSize: 0, color: 'secondary', maxWidth: 340 }}>
                  {seriesState === 'missing'
                    ? 'No time series for this variable: it is only in the map store.'
                    : timeseries
                      ? 'The time-series copy of this variable is not chunked for point reads yet.'
                      : 'No time-series copy of this store yet: use the Python snippet for a series at this point.'}
                </Text>
              ) : null}
              <Button type='button' onClick={clearPick} sx={chipSx}>
                Clear
              </Button>
            </Flex>
          </Flex>
          {seriesOpen && seriesOk && timeseries && current && (
            <PointSeries
              key={`${current.name}:${pick.lng}:${pick.lat}:${initLabel}`}
              url={timeseries}
              variable={current.name}
              lat={pick.lat}
              lon={pick.lng}
              init={initLabel}
              units={units && units !== '1' ? units : undefined}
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
