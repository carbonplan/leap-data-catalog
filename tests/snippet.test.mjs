import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as snippets from '../utils/snippet.ts'

const { pyCall, viewSnippet } = snippets
// Calls joined back on one line, so the tests below do not depend on where they break.
const oneLine = (code) =>
  code
    .replace(/\(\n +/g, '(')
    .replace(/,\n\)/g, ')')
    .replace(/,\n +(?=[a-z_]+=)/g, ', ')
const openSnippet = (...args) => oneLine(snippets.openSnippet(...args))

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
    /open_zarr\(ObjectStore\(store, read_only=True\), zarr_format=3, chunks='auto'\)/,
  )
  assert.match(
    zarr('https://b.s3.us-west-2.amazonaws.com/a.zarr', 's3://b/a.zarr', 2),
    /from_url\('s3:\/\/b\/a\.zarr', region='us-west-2', skip_signature=True\)[\s\S]*zarr_format=2, chunks='auto'\)/,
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
    /session = repo\.readonly_session\('main'\)\nds = xr\.open_zarr\(session\.store, group='climatology\/monthly', chunks='auto'\)/,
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
  assert.match(v, /^# pip install -U icechunk gribberish /)
  assert.match(
    openSnippet(
      osn('c', { virtual: true, containers: ['s3://noaa-hrrr-bdp-pds/'] }),
    ),
    /^# pip install -U icechunk gribberish /,
  )
  const nc = openSnippet(
    osn('c', { virtual: true, containers: ['s3://leap-pangeo-pipeline/'] }),
  )
  assert.doesNotMatch(nc, /gribberish/)
  assert.match(
    nc,
    /credentials\(\{'s3:\/\/leap-pangeo-pipeline\/': icechunk\.s3_anonymous_credentials\(\)\}\)\n/,
  )
})

test('a time-series store opens as ts, so both stores can be open at once', () => {
  const store = osn('arco/ostia-timeseries.icechunk', { timeseries: true })
  assert.match(openSnippet(store, 'ts'), /\nts = xr\.open_zarr\(/)
  assert.match(openSnippet(store), /\nds = xr\.open_zarr\(/)
})

test('dynamical.org stores open by id, with no versioned path', () => {
  const store = {
    id: 'data-timeseries',
    url: 'https://b.s3.us-west-2.amazonaws.com/noaa-gfs-analysis/v0.1.0.icechunk',
    nativeUrl: 's3://b/noaa-gfs-analysis/v0.1.0.icechunk',
    format: 'icechunk',
    dynamicalId: 'noaa-gfs-analysis',
  }
  assert.equal(
    openSnippet(store, 'ts'),
    `# pip install -U dynamical-catalog xarray zarr dask cftime
# Needs Python 3.12 or later
import dynamical_catalog

ts = dynamical_catalog.open('noaa-gfs-analysis', chunks='auto')
`,
  )
  const grib = { virtual: true, containers: ['s3://noaa-gfs-bdp-pds/'] }
  assert.match(
    openSnippet({ ...store, ...grib, group: 'pressure_level' }),
    /^# pip install -U dynamical-catalog gribberish [\s\S]*open\('noaa-gfs-analysis', group='pressure_level', chunks='auto'\)/,
  )
  // A catalog built before `leap:dynamical_id` still gets the icechunk snippet.
  assert.match(openSnippet({ ...store, dynamicalId: undefined }), /v0\.1\.0/)
})

test('long calls have one argument per line', () => {
  assert.equal(pyCall('f', ['a=1', 'b=2']), 'f(a=1, b=2)')
  const long = `prefix='${'x'.repeat(70)}'`
  assert.equal(pyCall('f', [long, 'b=2']), `f(\n    ${long},\n    b=2,\n)`)
})

test('every snippet starts with an install line that includes cftime', () => {
  const ice = openSnippet(osn('arco/x.icechunk'))
  const zarr = openSnippet({
    id: 'data',
    url: 'https://storage.googleapis.com/cmip6/a',
    nativeUrl: 'gs://cmip6/a',
    format: 'zarr',
  })
  assert.match(ice, /^# pip install -U icechunk xarray zarr dask cftime\n/)
  assert.match(zarr, /^# pip install -U obstore xarray zarr dask cftime\n/)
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
    "# 2019-07-01\nda = ds['analysed_sst'].isel(time=54)",
  )
  // A whole-world map reports a hair under 360 degrees of longitude.
  assert.equal(
    viewSnippet({ ...view, bounds: [-179.9999, -95, 179.9999, 95] }),
    "# 2019-07-01\nda = ds['analysed_sst'].isel(time=54)",
  )
  const area = (bounds, lonMax) =>
    oneLine(viewSnippet({ ...view, bounds, lonMax }))
      .split('\n')
      .slice(2)
  const atlantic = [-80.123, 30, -60, 50.456]
  assert.deepEqual(area(atlantic, 179.75), [
    "da = da.sortby('lat').sel(lat=slice(30, 50.46), lon=slice(-80.12, -60))",
  ])
  assert.deepEqual(area(atlantic, 359.5), [
    "da = da.sortby('lat').sel(lat=slice(30, 50.46), lon=slice(279.88, 300))",
  ])
  // A view over the edge of the store's longitudes is two ranges: the antimeridian or the prime meridian.
  assert.deepEqual(area([170, -90, 190, 90], 179.75), [
    'da = da.where((da.lon >= 170) | (da.lon <= -170), drop=True)',
  ])
  assert.deepEqual(area([-10, -90, 10, 90], 359.5), [
    'da = da.where((da.lon >= 350) | (da.lon <= 10), drop=True)',
  ])
  assert.deepEqual(area([0, -90, 180, 90], 179.75), [
    "da = da.sortby('lat').sel(lon=slice(0, 180))",
  ])
  // No known longitudes: latitude only.
  assert.deepEqual(area(atlantic), [
    "da = da.sortby('lat').sel(lat=slice(30, 50.46))",
  ])
  // Projected grids get no area filter; no labels, no comment.
  assert.equal(
    viewSnippet({ variable: 'sm', sel: { time: 0 }, labels: {} }),
    "da = ds['sm'].isel(time=0)",
  )
})
