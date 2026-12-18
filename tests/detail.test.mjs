import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  dimensionNote,
  dimensionRows,
  shapeLine,
  sharedDimensions,
  variableRows,
} from '../utils/cube.ts'
import { jsonLd } from '../utils/json-ld.ts'
import {
  cfDates,
  cfDurations,
  colormapFor,
  colormapName,
  colorRange,
  dataRange,
  fillValue,
  mapBounds,
  rainRange,
  sampleBox,
  viewDiagonal,
} from '../utils/map.ts'

const cube = {
  'cube:dimensions': {
    time: {
      type: 'temporal',
      extent: ['2021-05-01T06:00:00Z', null],
      unit: 'seconds since 1970-01-01',
    },
    lat: { type: 'spatial', axis: 'y', extent: [-89.5, 89.5], size: 180 },
    season: { type: 'other', values: ['DJF', 'MAM', 'SON'], size: 3 },
  },
  'cube:variables': {
    tas: { dimensions: ['time', 'lat'], unit: 'K', long_name: 'Air temp' },
    pr: { dimensions: ['time'], comment: 'none' },
  },
}

test('dimension rows: open time range, values, no time unit', () => {
  const [time, lat, season] = dimensionRows(cube)
  assert.deepEqual(time, {
    name: 'time',
    size: 'growing',
    from: '2021-05-01T06:00',
    to: 'present',
    unit: '',
  })
  assert.deepEqual([lat.size, lat.from, lat.to], ['180', '-89.5', '89.5'])
  assert.deepEqual([season.from, season.to], ['DJF', 'SON'])
})

test('dimension rows: lead times in hours, grouped digits', () => {
  const [lead, time] = dimensionRows({
    'cube:dimensions': {
      lead_time: {
        type: 'other',
        extent: [0, 1382400],
        size: 209,
        unit: 'seconds',
      },
      time: { type: 'temporal', size: 1323648, extent: ['1940-01-01', null] },
    },
  })
  assert.deepEqual([lead.from, lead.to, lead.unit], ['0', '384', 'hours'])
  assert.equal(time.size, '1,323,648')
})

test('variables are sorted and filter on name or label', () => {
  assert.deepEqual(
    variableRows(cube).map((v) => v.name),
    ['pr', 'tas'],
  )
  assert.equal(variableRows(cube)[0].label, '')
  assert.deepEqual(
    variableRows(cube, ' AIR ').map((v) => v.name),
    ['tas'],
  )
})

test('shared dimensions are said once; a variable names only what differs', () => {
  const of = (...dims) => ({
    'cube:variables': Object.fromEntries(
      dims.map((d, i) => [`v${i}`, { dimensions: d }]),
    ),
  })
  const yx = ['time', 'y', 'x']
  assert.deepEqual(sharedDimensions(of(yx, yx)), yx)
  assert.deepEqual(sharedDimensions(of(yx, yx, ['y'])), yx)
  assert.equal(sharedDimensions(of(yx, ['y'])), undefined)
  assert.equal(dimensionNote(yx, yx), '')
  assert.equal(dimensionNote(['time', 'level', 'y', 'x'], yx), '+ level')
  assert.equal(dimensionNote(['y', 'x'], yx), '(y, x)')
  assert.equal(dimensionNote(['y'], undefined), '(y)')
  assert.equal(shapeLine(cube), 'time: growing · lat: 180 · season: 3')
})

test('cf time: units, bigint, calendars JavaScript cannot express', () => {
  assert.deepEqual(cfDates([0n, 31n], 'days since 2000-01-01'), [
    '2000-01-01',
    '2000-02-01',
  ])
  assert.deepEqual(cfDates([1.5], 'hours since 1970-01-01 00:00:00'), [
    '1970-01-01 01:30',
  ])
  assert.deepEqual(cfDates([0, 1], 'hours since 2014-10-01'), [
    '2014-10-01 00:00',
    '2014-10-01 01:00',
  ])
  assert.equal(cfDates([1], 'days since 2000-01-01', 'noleap'), undefined)
  assert.equal(cfDates([1], 'months since 2000-01-01'), undefined)
  assert.equal(cfDates([1], 'm'), undefined)
})

test('lead times show as hours', () => {
  assert.deepEqual(cfDurations([0, 21600, 5400n], 'seconds'), [
    '+0 h',
    '+6 h',
    '+1.5 h',
  ])
  assert.equal(cfDurations([1], 'days since 2000-01-01'), undefined)
  assert.equal(cfDurations([1], undefined), undefined)
})

test('colour range ignores missing values and outliers', () => {
  const values = Array.from({ length: 101 }, (_, i) => i)
  assert.deepEqual(dataRange([...values, NaN, Infinity]), [2, 98])
  assert.equal(dataRange([NaN]), undefined)
  assert.equal(dataRange([3, 3, 3]), undefined)
})

test('rain range ignores dry cells', () => {
  const dry = Array(1000).fill(0)
  const wet = Array.from({ length: 10 }, (_, i) => i + 1)
  assert.deepEqual(rainRange([...dry, ...wet, NaN]), [0, 10])
  assert.equal(rainRange(dry), undefined)
})

test('map bounds stay inside mercator', () => {
  assert.deepEqual(mapBounds([-180, -90, 180, 90]), [
    [-180, -85],
    [180, 85],
  ])
})

test('large grids are sampled around the centre', () => {
  const box = [
    [-180, -80],
    [180, 80],
  ]
  assert.deepEqual(sampleBox(box, 100, 400)[0], [-180, -80])
  assert.deepEqual(sampleBox(box, 400, 100).slice(0, 3), [
    [-90, -40],
    [90, -40],
    [90, 40],
  ])
})

test('fill values: plain numbers and the base64 that xarray writes', () => {
  assert.equal(fillValue('AAAAAPBp+MA='), -99999)
  assert.equal(fillValue('AAAAAAAA+H8='), undefined) // NaN
  assert.equal(fillValue(-9999), -9999)
  assert.equal(fillValue('none'), undefined)
})

const detail = {
  slug: 'x',
  title: 'X',
  description: '</script><script>alert(1)</script>',
  bbox: [-180, -90, 180, 90],
  tags: [],
  citations: [],
  stores: [],
  provenance: { providers: [] },
  start: '0120-01-01T00:00:00Z',
  end: '0200-01-01T00:00:00Z',
}

test('json-ld cannot close its script element; model years are left out', () => {
  const s = jsonLd(detail)
  assert.doesNotMatch(s, /</)
  const parsed = JSON.parse(s)
  assert.equal(parsed.description, detail.description)
  assert.equal(parsed.temporalCoverage, undefined)
})

test('a map has the colors of its card', () => {
  const cards = JSON.parse(readFileSync('catalog/thumbnails.json', 'utf8'))
  // MEAN_CMAPS in build_thumbnails.py: rain cards with their own colormap, whose pages have no map.
  const noMap = /^(google-pardig|nasa-imerg|noaa-mrms|ucsb-chc-chirps)-/
  for (const [id, { variable, cmap }] of Object.entries(cards))
    if (!noMap.test(id)) assert.equal(colormapName(variable), cmap, id)
  for (const oneWay of [
    'downward_short_wave_radiation_flux_surface',
    'upward_long_wave_radiation_flux_top_of_atmosphere',
    'uv_b_downward_solar_flux_surface',
  ])
    assert.equal(colormapName(oneWay), 'cmo.solar', oneWay)
  assert.equal(colormapName('sensible_heat_flux_surface'), 'RdBu_r')
  assert.equal(colormapName('unheard_of'), 'viridis')
  assert.equal(colormapFor('GPP').length, 11)
  assert.equal(colormapFor('GPP')[0], '#ffffe5')
})

test('diverging ranges are centered on zero, others are left alone', () => {
  assert.deepEqual(colorRange('lwe_thickness', [-0.29, 0.19]), [-0.29, 0.29])
  assert.deepEqual(colorRange('GPP', [1.4, 6.6]), [1.4, 6.6])
  assert.deepEqual(colorRange('wind_v_10m', [-4, 9]), [-9, 9])
  assert.deepEqual(colorRange('wind_direction_10m', [12, 350]), [0, 360])
})

test('viewDiagonal spans the overlap of the view and the data', () => {
  const data = [
    [-120, 20],
    [-60, 50],
  ]
  const view = (w, s, e, n) => [
    [w, s],
    [e, n],
  ]
  assert.deepEqual(viewDiagonal(view(-250, -85, 250, 30), data), [
    [-120, 20],
    [-60, 30],
    [-120, 20],
  ])
  assert.equal(viewDiagonal(view(0, 20, 10, 50), data), undefined)
})
