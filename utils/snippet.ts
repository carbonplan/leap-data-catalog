import type { Store } from '@/types/types'

const awsRegion = (https: URL) =>
  https.hostname.match(/s3\.([\w-]+)\.amazonaws/)?.[1]

const icechunkStorage = (store: Store) => {
  // https-only stores (e.g. Cloudflare R2) have no s3:// alternate.
  if (store.nativeUrl!.startsWith('https://'))
    return `icechunk.http_storage('${store.url}')`
  const s3 = new URL(store.nativeUrl!)
  const https = new URL(store.url)
  const prefix = s3.pathname.slice(1)
  // AWS buckets need a region; S3-compatible hosts (OSN) need an endpoint.
  const place = https.hostname.endsWith('amazonaws.com')
    ? `region='${awsRegion(https)}'`
    : `endpoint_url='${https.origin}'`
  return `icechunk.s3_storage(bucket='${s3.hostname}', prefix='${prefix}', ${place}, anonymous=True)`
}

// Anonymous credentials for a virtual chunk container, by its scheme.
const anonymous = (prefix: string) =>
  prefix.startsWith('http')
    ? 'icechunk.Credentials.HttpAccess()'
    : prefix.startsWith('gs://')
      ? 'icechunk.gcs_credentials(anonymous=True)'
      : 'icechunk.s3_anonymous_credentials()'

const zarrGroup = (store: Store) =>
  store.group ? `, group='${store.group}'` : ''

// obstore options per host: anonymous gs/s3, plus region (AWS) or endpoint (OSN).
const obstoreOptions = (store: Store) => {
  const native = store.nativeUrl!
  if (native.startsWith('https://')) return ''
  const https = new URL(store.url)
  if (!native.startsWith('s3://')) return ', skip_signature=True'
  return https.hostname.endsWith('amazonaws.com')
    ? `, region='${awsRegion(https)}', skip_signature=True`
    : `, endpoint='${https.origin}', region='us-east-1', virtual_hosted_style_request=False, skip_signature=True`
}

// Explicit, since some buckets return 403 for a missing zarr.json and break version probing.
const zarrFormat = (store: Store) =>
  store.zarrFormat ? `, zarr_format=${store.zarrFormat}` : ''

// cftime decodes the model calendars (noleap, julian) some stores use.
const install = (pkgs: string) =>
  `# pip install ${pkgs} xarray zarr dask cftime\n`

const zarrSnippet = (store: Store) => `${install('obstore')}import xarray as xr
from obstore.store import from_url
from zarr.storage import ObjectStore

store = from_url('${store.nativeUrl}'${obstoreOptions(store)})
ds = xr.open_zarr(ObjectStore(store, read_only=True)${zarrGroup(store)}${zarrFormat(store)})
`

// A web store's time-series companion holds the same data chunked along time.
const timeseriesSnippet = (ts?: Store) =>
  ts
    ? `
# Same data chunked along time, for long series at a point or region
ts_repo = icechunk.Repository.open(${icechunkStorage(ts)})
ts = xr.open_zarr(ts_repo.readonly_session('main').store${zarrGroup(ts)})
`
    : ''

// shortcut: GRIB-backed means chunks in a NOAA or ECMWF open-data bucket (checked 2026-12: those use the gribberish codec,
// WeatherNext and PARDIG do not); read each store's codecs at build time if another GRIB source arrives.
const isGrib = (store: Store) =>
  !!store.virtual &&
  !!store.containers?.some((c) => /^[a-z0-9]+:\/\/(noaa|ecmwf)-/.test(c))

export const openSnippet = (store: Store, timeseries?: Store) =>
  store.format === 'icechunk'
    ? `${install(isGrib(store) ? 'icechunk gribberish' : 'icechunk')}import icechunk
import xarray as xr

${timeseries ? '# Chunked for maps: one time step over a wide area\n' : ''}storage = ${icechunkStorage(store)}
${
  store.virtual
    ? `# Virtual store: chunks are read anonymously from the original files here.
creds = icechunk.containers_credentials({
${(store.containers ?? []).map((p) => `    '${p}': ${anonymous(p)},`).join('\n')}
})
repo = icechunk.Repository.open(storage, authorize_virtual_chunk_access=creds)`
    : 'repo = icechunk.Repository.open(storage)'
}
session = repo.readonly_session('main')
${store.pyramid ? "# group '0' is the full-resolution level of the map pyramid\n" : ''}ds = xr.open_zarr(session.store${zarrGroup(store)})
${timeseriesSnippet(timeseries)}`
    : zarrSnippet(store)

/** What the map viewer is showing, for the snippet that loads the same slice. */
export interface MapView {
  variable: string
  /** Index along each non-spatial dimension, with its label when known. */
  sel: Record<string, number>
  labels: Record<string, string | undefined>
  /** Visible area [west, south, east, north] in degrees, on lat/lon grids only. */
  bounds?: [number, number, number, number]
  lat?: string
  lon?: string
}

const deg = (x: number) => String(Math.round(x * 100) / 100)

// `where(drop=True)` works whichever way lat runs; `% 360` matches both -180..180 and 0..360 longitudes.
const areaFilter = ({ bounds, lat, lon }: MapView) => {
  if (!bounds || !lat || !lon) return []
  const [w, e] = [bounds[0], bounds[2]]
  const [s, n] = [Math.max(-90, bounds[1]), Math.min(90, bounds[3])]
  const terms: string[] = []
  if (s > -90 || n < 90)
    terms.push(`(da.${lat} >= ${deg(s)}) & (da.${lat} <= ${deg(n)})`)
  // A whole-world view spans a hair under 360 degrees.
  if (e - w < 359) {
    const [a, b] = [((w % 360) + 360) % 360, ((e % 360) + 360) % 360]
    const op = a <= b ? '&' : '|'
    terms.push(
      `((da.${lon} % 360 >= ${deg(a)}) ${op} (da.${lon} % 360 <= ${deg(b)}))`,
    )
  }
  return terms.length ? [`da = da.where(${terms.join(' & ')}, drop=True)`] : []
}

export const viewSnippet = (view: MapView, ds = 'ds') => {
  const dims = Object.keys(view.sel)
  const isel = dims.map((d) => `${d}=${view.sel[d]}`).join(', ')
  const said = dims
    .map((d) => view.labels[d])
    .filter(Boolean)
    .join(', ')
  return [
    `da = ${ds}['${view.variable}']${isel ? `.isel(${isel})` : ''}${said ? `  # ${said}` : ''}`,
    ...areaFilter(view),
  ].join('\n')
}
