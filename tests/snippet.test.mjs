import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openSnippet, viewSnippet } from '../utils/snippet.ts'

const OSN = 'https://nyu1.osn.mghpcc.org'
const osn = (key, extra) => ({
  id: 'data',
  url: `${OSN}/leap-pangeo-pipeline/${key}`,
  nativeUrl: `s3://leap-pangeo-pipeline/${key}`,
  format: 'icechunk',
  ...extra,
})

test('zarr opens through obstore with options per host and an explicit zarr_format', () => {
  const zarr = (url, nativeUrl, zarrFormat) =>
    openSnippet({ id: 'data', url, nativeUrl, format: 'zarr', zarrFormat })
  const osnSnip = zarr(
    `${OSN}/leap-pangeo-pipeline/C.zarr`,
    's3://leap-pangeo-pipeline/C.zarr',
    3,
  )
  assert.match(
    osnSnip,
    /from_url\('s3:\/\/leap-pangeo-pipeline\/C\.zarr', endpoint='https:\/\/nyu1[^)]*virtual_hosted_style_request=False, skip_signature=True\)/,
  )
  assert.match(
    osnSnip,
    /open_zarr\(ObjectStore\(store, read_only=True\), zarr_format=3\)/,
  )
  assert.match(
    zarr('https://b.s3.us-west-2.amazonaws.com/a.zarr', 's3://b/a.zarr', 2),
    /from_url\('s3:\/\/b\/a\.zarr', region='us-west-2', skip_signature=True\)[\s\S]*zarr_format=2\)/,
  )
  const gcs = zarr('https://storage.googleapis.com/cmip6/a', 'gs://cmip6/a')
  assert.match(gcs, /from_url\('gs:\/\/cmip6\/a', skip_signature=True\)/)
  assert.doesNotMatch(gcs, /zarr_format/)
})

test('icechunk uses an endpoint on OSN, a region on AWS, http when https-only', () => {
  assert.match(openSnippet(osn('GPCP-daily')), /endpoint_url='https:\/\/nyu1/)
  assert.match(
    openSnippet({
      id: 'data',
      url: 'https://s3.us-west-2.amazonaws.com/dotted.bucket/x',
      nativeUrl: 's3://dotted.bucket/x',
      format: 'icechunk',
    }),
    /bucket='dotted\.bucket', prefix='x', region='us-west-2'/,
  )
  const r2 = 'https://x.r2.dynamical.org/a.icechunk'
  assert.ok(
    openSnippet({
      id: 'data',
      url: r2,
      nativeUrl: r2,
      format: 'icechunk',
    }).includes(`http_storage('${r2}')`),
  )
})

test('group and virtual', () => {
  assert.match(
    openSnippet(osn('c', { group: 'climatology/monthly' })),
    /session\.store, group='climatology\/monthly'\)/,
  )
  assert.doesNotMatch(openSnippet(osn('c')), /authorize_virtual|group=/)
  const v = openSnippet(
    osn('c', {
      virtual: true,
      containers: ['gs://ecmwf-open-data/', 's3://ecmwf-forecasts/'],
    }),
  )
  assert.match(v, /authorize_virtual_chunk_access=creds/)
  assert.match(
    v,
    /'gs:\/\/ecmwf-open-data\/': icechunk\.gcs_credentials\(anonymous=True\),\n    's3:\/\/ecmwf-forecasts\/': icechunk\.s3_anonymous_credentials\(\),/,
  )
  assert.doesNotMatch(v, /fetch_config/)
  // GRIB stores (NOAA, ECMWF buckets) need gribberish; NetCDF and Zarr ones do not.
  assert.match(v, /^# pip install icechunk gribberish /)
  assert.match(
    openSnippet(
      osn('c', { virtual: true, containers: ['s3://noaa-hrrr-bdp-pds/'] }),
    ),
    /^# pip install icechunk gribberish /,
  )
  const nc = openSnippet(
    osn('c', { virtual: true, containers: ['s3://leap-pangeo-pipeline/'] }),
  )
  assert.doesNotMatch(nc, /gribberish/)
})

test('pyramid level 0, with its time-series store', () => {
  const s = openSnippet(
    osn('arco/ostia.icechunk', { group: '0', pyramid: true }),
    osn('arco/ostia-timeseries.icechunk', { timeseries: true }),
  )
  assert.match(
    s,
    /full-resolution level[^\n]*\nds = xr\.open_zarr\(session\.store, group='0'\)/,
  )
  assert.match(s, /# Chunked for maps/)
  assert.match(
    s,
    /ts_repo = icechunk\.Repository\.open\(icechunk\.s3_storage\(bucket='leap-pangeo-pipeline', prefix='arco\/ostia-timeseries\.icechunk'/,
  )
  assert.match(
    s,
    /ts = xr\.open_zarr\(ts_repo\.readonly_session\('main'\)\.store\)/,
  )
  assert.doesNotMatch(openSnippet(osn('c')), /ts_repo|pyramid|Chunked for maps/)
})

test('every snippet starts with an install line that includes cftime', () => {
  const ice = openSnippet(osn('arco/x.icechunk'))
  const zarr = openSnippet({
    id: 'data',
    url: 'https://storage.googleapis.com/cmip6/a',
    nativeUrl: 'gs://cmip6/a',
    format: 'zarr',
  })
  assert.match(ice, /^# pip install icechunk xarray zarr dask cftime\n/)
  assert.match(zarr, /^# pip install obstore xarray zarr dask cftime\n/)
})

test('view snippet selects the shown step and clips to the visible area', () => {
  const view = {
    variable: 'analysed_sst',
    sel: { time: 54 },
    labels: { time: '2019-07-01' },
    lat: 'lat',
    lon: 'lon',
  }
  assert.equal(
    viewSnippet({ ...view, bounds: [-200, -95, 200, 95] }),
    "da = ds['analysed_sst'].isel(time=54)  # 2019-07-01",
  )
  // A whole-world map reports a hair under 360 degrees of longitude.
  assert.equal(
    viewSnippet({ ...view, bounds: [-179.9999, -95, 179.9999, 95] }),
    "da = ds['analysed_sst'].isel(time=54)  # 2019-07-01",
  )
  const box = viewSnippet({ ...view, bounds: [-80.123, 30, -60, 50.456] })
  assert.match(box, /\(da\.lat >= 30\) & \(da\.lat <= 50\.46\)/)
  assert.match(
    box,
    /\(\(da\.lon % 360 >= 279\.88\) & \(da\.lon % 360 <= 300\)\)/,
  )
  // In 0..360 terms a box across the antimeridian is one range; one across the prime meridian wraps.
  assert.match(
    viewSnippet({ ...view, bounds: [170, -10, 190, 10] }),
    /\(\(da\.lon % 360 >= 170\) & \(da\.lon % 360 <= 190\)\)/,
  )
  assert.match(
    viewSnippet({ ...view, bounds: [-10, -10, 10, 10] }),
    /\(\(da\.lon % 360 >= 350\) \| \(da\.lon % 360 <= 10\)\)/,
  )
  // Projected grids get no area filter; no labels, no comment.
  assert.equal(
    viewSnippet({ variable: 'sm', sel: { time: 0 }, labels: {} }),
    "da = ds['sm'].isel(time=0)",
  )
})
