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

export const openSnippet = (store: Store, timeseries?: Store) =>
  store.format === 'icechunk'
    ? `${install('icechunk')}import icechunk
import xarray as xr

${timeseries ? '# Chunked for maps: one time step over a wide area\n' : ''}storage = ${icechunkStorage(store)}
${
  store.virtual
    ? `# Virtual store: allow anonymous reads of the chunk containers it references.
# GRIB-backed virtual stores also need \`pip install gribberish\`.
config = icechunk.Repository.fetch_config(storage)
creds = icechunk.containers_credentials({
    p: icechunk.Credentials.HttpAccess() if p.startswith('http') else icechunk.s3_anonymous_credentials()
    for p in config.virtual_chunk_containers
})
repo = icechunk.Repository.open(storage, authorize_virtual_chunk_access=creds)`
    : 'repo = icechunk.Repository.open(storage)'
}
session = repo.readonly_session('main')
${store.pyramid ? "# group '0' is the full-resolution level of the map pyramid\n" : ''}ds = xr.open_zarr(session.store${zarrGroup(store)})
${timeseriesSnippet(timeseries)}`
    : zarrSnippet(store)
