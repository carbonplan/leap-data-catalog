import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  domainColor,
  entrySpec,
  facetCounts,
  formatView,
  isNarrowed,
  matches,
  memberName,
  parseView,
  toEntries,
} from '../utils/listing.ts'

const item = (slug, extra) => ({
  slug,
  title: slug,
  summary: '',
  description: '',
  origin: 'leap',
  ongoing: false,
  bbox: [-180, -90, 180, 90],
  tags: [],
  stores: [],
  provenance: { providers: [] },
  ...extra,
})
const years = (a, b) => ({
  start: `${a}-01-01T00:00Z`,
  end: `${b}-12-31T00:00Z`,
})
const spec = (extra) =>
  entrySpec({ title: '', items: [item('x', extra)] }).replaceAll('\u00a0', ' ')
const view = (search = '') => parseView(search)
const titles = (items, search) =>
  toEntries(items, view(search)).map((e) => e.title)

test('view survives the url; defaults give no query; junk is dropped', () => {
  const s =
    '?q=ocean+%28carbon&domain=ocean&domain=carbon&kind=ML-ready&source=leap&format=zarr&map=yes&sort=longest&group=0&view=rows&open=NOAA+GFS'
  assert.equal(formatView(view(s)), s)
  assert.equal(formatView(view()), '')
  assert.equal(formatView(view('?domain=x&sort=toString&view=y&utm=1')), '')
})

test('search: every word, any field, no regex', () => {
  const f = item('era5', {
    title: 'ERA5 (ARCO)',
    provenance: { providers: [{ name: 'Google' }] },
  })
  const hit = (q) => matches(f, { ...view(), q })
  assert.ok(hit('(') && hit('google ERA5') && hit('  ') && hit('leap'))
  assert.ok(!hit('era5 ocean'))
})

test('search: words match from their start; aliases and variables count', () => {
  const hit = (f, q) => matches(f, { ...view(), q })
  const sst = item('oisst', { title: 'Daily sea surface temperature' })
  assert.ok(hit(sst, 'temp') && hit(sst, 'SST') && hit(sst, 'sea-surface'))
  assert.ok(!hit(sst, 'emperature') && !hit(sst, 'urface'))
  const research = item('r', { description: 'research data' })
  assert.ok(!hit(research, 'sea'))
  const vars = item('v', { variables: ['tos', 'sea_ice_concentration'] })
  assert.ok(hit(vars, 'tos') && hit(vars, 'sic') && hit(vars, 'sea ice'))
})

test('search: a name typed with a space matches the joined name', () => {
  const era5 = item('arco', { title: 'ERA5 Reanalysis' })
  const caravan = item('caravan', { description: 'ERA5 forcing, 5 variables' })
  const next = item('wn', { title: 'Google WeatherNext 2' })
  const hit = (f, q) => matches(f, { ...view(), q })
  assert.ok(hit(era5, 'era 5') && hit(era5, 'era 5 reanalysis'))
  assert.ok(hit(next, 'weather next') && hit(next, 'google weather next 2'))
  assert.ok(!hit(era5, 'era 6') && !hit(next, 'next weather'))
  assert.equal(titles([caravan, era5], '?q=era+5')[0], 'ERA5 Reanalysis')
})

test('a search or any filter narrows the list; sort and layout do not', () => {
  assert.ok(isNarrowed(view('?q=sst')) && isNarrowed(view('?map=yes')))
  assert.ok(!isNarrowed(view('?q=+&sort=az&group=0&view=rows')))
})

test('search ranks title over description over variables, then featured', () => {
  const all = [
    item('gfs', { featured: 1, variables: ['mean sea level pressure'] }),
    item('desc', { description: 'sea level rise' }),
    item('ecmwf', { featured: 2, summary: 'sub-seasonal forecasts' }),
    item('ostia', { title: 'OSTIA sea surface temperature' }),
  ]
  const found = (q) => all.filter((f) => matches(f, { ...view(), q }))
  assert.deepEqual(titles(found('sea'), '?q=sea'), [
    'OSTIA sea surface temperature',
    'desc',
    'gfs',
    'ecmwf',
  ])
  assert.deepEqual(titles(all, ''), [
    'gfs',
    'ecmwf',
    'desc',
    'OSTIA sea surface temperature',
  ])
})

test('facets: OR inside, AND across, counts ignore their own selection', () => {
  const all = [
    item('a', { tags: ['ocean', 'forecast'] }),
    item('b', { tags: ['land', 'forecast'] }),
    item('c', {
      tags: ['land', 'simulation'],
      stores: [{ viewer: true, format: 'icechunk', virtual: true }],
    }),
  ]
  const v = view('?domain=ocean&domain=land&kind=forecast')
  assert.deepEqual(
    all.filter((f) => matches(f, v)).map((f) => f.slug),
    ['a', 'b'],
  )
  const [domain, kind, , map] = facetCounts(all, v)
  assert.deepEqual(domain.values, [
    { value: 'ocean', count: 1 },
    { value: 'land', count: 1 },
  ])
  assert.deepEqual(kind.values, [
    { value: 'forecast', count: 2 },
    { value: 'simulation', count: 1 },
  ])
  assert.deepEqual(map.values, [{ value: 'yes', count: 0 }])
  assert.ok(!facetCounts(all, v).some((f) => f.key === 'format'))
})

test('format facet: shown only with tabular stores; virtual is not split out', () => {
  const all = [
    item('a', { stores: [{ format: 'zarr' }] }),
    item('b', { stores: [{ format: 'icechunk', virtual: true }] }),
    item('c', { stores: [{ format: 'parquet' }] }),
  ]
  const found = (s) => all.filter((f) => matches(f, view(s))).map((f) => f.slug)
  assert.deepEqual(found('?format=icechunk'), ['b'])
  assert.deepEqual(found('?format=parquet'), ['c'])
  const format = facetCounts(all, view()).find((f) => f.key === 'format')
  assert.deepEqual(
    format.values.map((v) => v.value),
    ['icechunk', 'zarr', 'parquet'],
  )
})

test('default order: LEAP, then other, then dynamical; map and data thumbnail first', () => {
  const all = [
    item('dyn', { origin: 'dynamical', stores: [{ viewer: true }] }),
    item('ext', { origin: 'external' }),
    item('a plain'),
    item('b thumb', { thumbnailIsMap: true }),
    item('c map', { stores: [{ viewer: true }] }),
  ]
  assert.deepEqual(titles(all, ''), [
    'c map',
    'b thumb',
    'a plain',
    'ext',
    'dyn',
  ])
  assert.deepEqual(titles(all, '?sort=az'), [
    'a plain',
    'b thumb',
    'c map',
    'dyn',
    'ext',
  ])
})

test('grouping keeps every dataset; a group of one shows as itself', () => {
  const all = ['GFS b', 'GFS a', 'HRRR a'].map((t) =>
    item(t, { modelName: t.split(' ')[0], origin: 'dynamical' }),
  )
  const entries = toEntries([...all, item('GFS')], view())
  assert.deepEqual(
    entries.map((e) => [e.title, e.items.length]),
    [
      ['GFS', 1],
      ['GFS', 2],
      ['HRRR a', 1],
    ],
  )
  assert.equal(toEntries(all, view('?group=0')).length, 3)
})

test('sorting', () => {
  const all = [
    item('Srtm', years(2000, 2000)),
    item('Metaflux', { ...years(2001, 2021), featured: 1 }),
    item('Control', years('0120', '0200')),
    item('Undated'),
    item('A', { ...years(2020, 2026), origin: 'dynamical' }),
  ]
  assert.deepEqual(titles(all, '?sort=longest'), [
    'Control',
    'Metaflux',
    'A',
    'Srtm',
    'Undated',
  ])
  assert.equal(titles(all, '?sort=az')[0], 'A')
  // featured lead the default sort; the rest keep LEAP before dynamical.org
  assert.equal(titles(all, '')[0], 'Metaflux')
  assert.equal(titles(all, '').at(-1), 'A')
  assert.equal(titles(all, '?q=t').at(0), 'Metaflux')
})

test('spec line leaves out what is missing', () => {
  assert.equal(spec(), '')
  assert.equal(spec(years(1982, 2023)), 'Global · 1982–2023')
  assert.equal(spec(years('0120', '0200')), 'Global · model years 120–200')
  assert.equal(spec({ bbox: [-180, -50, 180, 50] }), '50°S to 50°N')
  assert.equal(spec({ bbox: [0, 0, 10, 10] }), 'Regional')
  assert.equal(spec({ coverage: 'regional' }), 'Regional')
  assert.equal(
    spec({
      ...years(2020, 2026),
      ongoing: true,
      spatialDomain: 'Global',
      spatialResolution:
        '0-240 hours: 0.25 degrees (~20km), 246-840 hours: 0.5 degrees (~40km)',
      timeResolution: 'Forecasts initialized every 1 hours',
    }),
    'Global · 0.25° then 0.5° · hourly · 2020–present',
  )
  assert.equal(
    spec({ spatialDomain: 'Peru', timeResolution: '3.0 hours' }),
    'Peru · 3 hours',
  )
})

test('names in a group drop the model only at a word break', () => {
  const name = (title) => memberName({ title, modelName: 'NOAA RTMA' })
  assert.equal(name('NOAA RTMA analysis, virtual'), 'Analysis, virtual')
  assert.equal(name('NOAA RTMA-RU analysis'), 'NOAA RTMA-RU analysis')
  assert.equal(name('NOAA RTMA'), 'NOAA RTMA')
})

test('first domain follows the fixed order', () => {
  assert.equal(domainColor(['carbon', 'ocean']), domainColor(['ocean']))
  assert.equal(domainColor(['x']), '#a9b4c4')
})

test('spec line wraps between parts and after commas, not inside parts', () => {
  const s = entrySpec({
    title: '',
    items: [
      item('x', {
        spatialResolution: '0.1° ocean, 1° air',
        ...years(120, 200),
      }),
    ],
  })
  assert.ok(!s.includes(' · '), s)
  assert.ok(s.includes('ocean, 1°'), s)
})

test('mappedCopy finds the virtual copy with a map, exact slug first', async () => {
  const { mappedCopy } = await import('../utils/listing.ts')
  const map = { stores: [{ viewer: true }] }
  const base = item('noaa-gefs-analysis')
  const copy = item('noaa-gefs-analysis-0-25-degree-virtual', map)
  assert.equal(mappedCopy(base, [copy]), copy)
  const exact = item('noaa-gefs-analysis-virtual', map)
  assert.equal(mappedCopy(base, [copy, exact]), exact)
  assert.equal(
    mappedCopy(base, [item('noaa-gefs-analysis-0-25-degree-virtual')]),
    undefined,
  )
  assert.equal(
    mappedCopy(item('noaa-gfs'), [item('noaa-gefs-x-virtual', map)]),
    undefined,
  )
})

test('entrySummary: shared summary, else the kinds the group holds', async () => {
  const { entrySummary } = await import('../utils/listing.ts')
  const a = item('a', { summary: 'Same.', tags: ['forecast'] })
  const b = item('b', { summary: 'Same.', tags: ['analysis'] })
  assert.equal(entrySummary({ title: 'NOAA GFS', items: [a, b] }), 'Same.')
  const c = item('c', { summary: 'Other.', tags: ['forecast'] })
  assert.equal(
    entrySummary({ title: 'NOAA GFS', items: [a, b, c] }),
    'Analyses and forecasts from NOAA GFS.',
  )
  assert.equal(
    entrySummary({
      title: 'X',
      items: [item('d', { summary: '1' }), item('e', { summary: '2' })],
    }),
    'Datasets from X.',
  )
  const gfs = (id, summary, kind) => item(id, { summary, tags: [kind] })
  assert.equal(
    entrySummary({
      title: 'NOAA GFS',
      items: [
        gfs(
          'f',
          'Weather forecasts from the GFS operated by NCEP.',
          'forecast',
        ),
        gfs('g', 'Weather analysis from the GFS operated by NCEP.', 'analysis'),
      ],
    }),
    'Analyses and forecasts from the GFS operated by NCEP.',
  )
})

test('facet labels are capitalized, ML-ready kept', async () => {
  const { facetLabel } = await import('../utils/listing.ts')
  assert.equal(facetLabel('domain', 'ocean'), 'Ocean')
  assert.equal(facetLabel('kind', 'ML-ready'), 'ML-ready')
  assert.equal(facetLabel('map', 'yes'), 'Has map')
})
