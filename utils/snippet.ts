import type { Store } from '@/types/types'

/** A Python call on one line, or with an argument per line when that would be too long to read. */
export const pyCall = (head: string, args: string[]) => {
  const line = `${head}(${args.join(', ')})`
  return line.length <= 72
    ? line
    : `${head}(\n${args.map((arg) => `    ${arg},\n`).join('')})`
}

const awsRegion = (https: URL) =>
  https.hostname.match(/s3\.([\w-]+)\.amazonaws/)?.[1]

// `storage = ...`
const icechunkStorage = (store: Store) => {
  // https-only stores (e.g. Cloudflare R2) have no s3:// alternate.
  if (store.nativeUrl!.startsWith('https://'))
    return `storage = icechunk.http_storage('${store.url}')`
  const s3 = new URL(store.nativeUrl!)
  const https = new URL(store.url)
  const prefix = s3.pathname.slice(1)
  // AWS buckets need a region; S3-compatible hosts (OSN) need an endpoint.
  const place = https.hostname.endsWith('amazonaws.com')
    ? `region='${awsRegion(https)}'`
    : `endpoint_url='${https.origin}'`
  return pyCall('storage = icechunk.s3_storage', [
    `bucket='${s3.hostname}'`,
    `prefix='${prefix}'`,
    place,
    'anonymous=True',
  ])
}

// Anonymous credentials for a virtual chunk container, by its scheme.
const anonymous = (prefix: string) =>
  prefix.startsWith('http')
    ? 'icechunk.Credentials.HttpAccess()'
    : prefix.startsWith('gs://')
      ? 'icechunk.gcs_credentials(anonymous=True)'
      : 'icechunk.s3_anonymous_credentials()'

// obstore options per host: anonymous gs/s3, plus region (AWS) or endpoint (OSN).
const obstoreOptions = (store: Store) => {
  const native = store.nativeUrl!
  if (native.startsWith('https://')) return []
  const https = new URL(store.url)
  if (!native.startsWith('s3://')) return ['skip_signature=True']
  return https.hostname.endsWith('amazonaws.com')
    ? [`region='${awsRegion(https)}'`, 'skip_signature=True']
    : [
        `endpoint='${https.origin}'`,
        `region='us-east-1'`,
        'virtual_hosted_style_request=False',
        'skip_signature=True',
      ]
}

// Explicit, since some buckets return 403 for a missing zarr.json and break version probing.
const zarrFormat = (store: Store) =>
  store.zarrFormat ? [`zarr_format=${store.zarrFormat}`] : []

// 'auto' joins small chunks into far fewer dask tasks; a slice still reads only the chunks it needs.
const openZarr = (name: string, from: string, store: Store) =>
  pyCall(`${name} = xr.open_zarr`, [
    from,
    ...(store.group ? [`group='${store.group}'`] : []),
    ...(store.format === 'zarr' ? zarrFormat(store) : []),
    "chunks='auto'",
  ])

// cftime decodes the model calendars (noleap, julian) some stores use. -U: virtual stores need recent icechunk and gribberish.
const install = (pkgs: string) =>
  `# pip install -U ${pkgs} xarray zarr dask cftime\n`

const zarrSnippet = (
  store: Store,
  name: string,
) => `${install('obstore')}import xarray as xr
from obstore.store import from_url
from zarr.storage import ObjectStore

${pyCall('store = from_url', [`'${store.nativeUrl}'`, ...obstoreOptions(store)])}
${openZarr(name, 'ObjectStore(store, read_only=True)', store)}
`

// shortcut: GRIB-backed means chunks in a NOAA or ECMWF open-data bucket (checked 2026-12: those use the gribberish codec,
// WeatherNext and PARDIG do not); read each store's codecs at build time if another GRIB source arrives.
const isGrib = (store: Store) =>
  !!store.virtual &&
  !!store.containers?.some((c) => /^[a-z0-9]+:\/\/(noaa|ecmwf)-/.test(c))

const credentials = (containers: string[]) => {
  const items = containers.map((p) => `'${p}': ${anonymous(p)}`)
  const head = 'creds = icechunk.containers_credentials'
  return items.length === 1
    ? pyCall(head, [`{${items[0]}}`])
    : `${head}({\n${items.map((item) => `    ${item},\n`).join('')}})`
}

// The client looks up the current store, so copied code survives a new dataset version. -U skips dependencies
// that still satisfy it, so gribberish is named.
const dynamicalSnippet = (store: Store, name: string) =>
  `${install(isGrib(store) ? 'dynamical-catalog gribberish' : 'dynamical-catalog')}# Needs Python 3.12 or later
import dynamical_catalog

${pyCall(`${name} = dynamical_catalog.open`, [
  `'${store.dynamicalId}'`,
  ...(store.group ? [`group='${store.group}'`] : []),
  "chunks='auto'",
])}
`

/** `name` is the variable the dataset is opened as. */
export const openSnippet = (store: Store, name = 'ds') =>
  store.dynamicalId
    ? dynamicalSnippet(store, name)
    : store.format === 'icechunk'
      ? `${install(isGrib(store) ? 'icechunk gribberish' : 'icechunk')}import icechunk
import xarray as xr

${icechunkStorage(store)}
${
  store.virtual
    ? `${credentials(store.containers ?? [])}
repo = icechunk.Repository.open(storage, authorize_virtual_chunk_access=creds)`
    : 'repo = icechunk.Repository.open(storage)'
}
session = repo.readonly_session('main')
${openZarr(name, 'session.store', store)}
`
      : zarrSnippet(store, name)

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
  /** The store's largest longitude, read from it: the catalog's can be out of date. */
  lonMax?: number
}

const deg = (x: number) => String(Math.round(x * 100) / 100)

// Sorted first, as many stores run north to south and a slice must follow the order.
const areaFilter = ({ bounds, lat, lon, lonMax }: MapView) => {
  if (!bounds || !lat || !lon) return []
  const [west, south, east, north] = bounds
  const slices: string[] = []
  const lines: string[] = []
  if (south > -90 || north < 90)
    slices.push(
      `${lat}=slice(${deg(Math.max(-90, south))}, ${deg(Math.min(90, north))})`,
    )
  // A whole-world view spans a hair under 360 degrees.
  if (lonMax !== undefined && east - west < 359) {
    // The view in the store's own longitudes: 0 to 360 or -180 to 180.
    const start = lonMax > 180 ? 0 : -180
    const a = start + ((((west - start) % 360) + 360) % 360)
    const b = a + east - west
    if (b <= start + 360) slices.push(`${lon}=slice(${deg(a)}, ${deg(b)})`)
    else
      lines.push(
        `da = da.where((da.${lon} >= ${deg(a)}) | (da.${lon} <= ${deg(b - 360)}), drop=True)`,
      )
  }
  if (slices.length)
    lines.unshift(pyCall(`da = da.sortby('${lat}').sel`, slices))
  return lines
}

export const viewSnippet = (view: MapView) => {
  const names = Object.keys(view.sel)
  const isel = names.map((d) => `${d}=${view.sel[d]}`).join(', ')
  const said = names
    .map((d) => view.labels[d])
    .filter(Boolean)
    .join(', ')
  return [
    ...(said ? [`# ${said}`] : []),
    `da = ds['${view.variable}']${isel ? `.isel(${isel})` : ''}`,
    ...areaFilter(view),
  ].join('\n')
}
