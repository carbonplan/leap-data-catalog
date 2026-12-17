import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  anomaly,
  cachedStore,
  climatology,
  decodeCF,
  gridLon,
  lineMean,
  memberLines,
  nearestIndex,
  readsPerPoint,
  toCsv,
} from '../utils/point-series.ts'

test('reads per point count inner chunks of a sharded array', () => {
  const sharded = {
    shape: [15340, 3600, 7200],
    chunk_grid: { configuration: { chunk_shape: [8960, 128, 128] } },
    codecs: [
      {
        name: 'sharding_indexed',
        configuration: { chunk_shape: [8960, 32, 32] },
      },
    ],
  }
  assert.equal(readsPerPoint(sharded, 0), 2)
  const web = {
    shape: [15340, 3600, 7200],
    chunk_grid: { configuration: { chunk_shape: [1, 450, 480] } },
    codecs: [{ name: 'bytes' }],
  }
  assert.equal(readsPerPoint(web, 0), 15340)
})

test('nearest cell, in the grid longitude convention', () => {
  assert.equal(nearestIndex([-1, 0, 1, 2], 0.6), 2)
  assert.equal(gridLon([0.5, 180.5, 359.5], -73.9), 286.1)
  assert.equal(gridLon([-179.5, 179.5], -73.9), -73.9)
})

test('decodeCF masks the fill value, then scales', () => {
  assert.deepEqual(
    decodeCF(
      Int16Array.from([100, -32768]),
      { scale_factor: 0.01, add_offset: 273.15 },
      -32768,
    ).map((v) => (Number.isNaN(v) ? 'nan' : +v.toFixed(2))),
    [274.15, 'nan'],
  )
})

test('climatology and anomaly by calendar month', () => {
  const labels = ['2000-01-01', '2000-02-01', '2001-01-01', '2001-02-01']
  const values = [1, 10, 3, NaN]
  const clim = climatology(labels, values)
  assert.equal(clim[0], 2)
  assert.equal(clim[1], 10)
  assert.ok(Number.isNaN(clim[2]))
  assert.deepEqual(anomaly(labels, values).slice(0, 3), [-1, 0, 1])
})

test('csv leaves missing values empty', () => {
  assert.equal(
    toCsv(['time', 'sst'], ['2000-01-01', '2000-01-02'], [[1.5, NaN]]),
    'time,sst\n2000-01-01,1.5\n2000-01-02,\n',
  )
  assert.equal(
    toCsv(['lead_time', 'm0', 'm1'], ['+0 h'], [[1], [2]]),
    'lead_time,m0,m1\n+0 h,1,2\n',
  )
  assert.equal(
    toCsv(['t', 'v'], ['a'], [[1]], ['Dataset: x', 'Cite: a\nb']),
    '# Dataset: x\n# Cite: a b\nt,v\na,1\n',
  )
})

test('forecast reads count lead time and member chunks', () => {
  // GEFS 35-day: (init_time, ensemble_member, lead_time, latitude, longitude)
  const gefs = {
    shape: [1000, 31, 181, 721, 1440],
    chunk_grid: { configuration: { chunk_shape: [1, 31, 192, 374, 368] } },
    codecs: [
      {
        name: 'sharding_indexed',
        configuration: { chunk_shape: [1, 31, 64, 17, 16] },
      },
    ],
  }
  assert.equal(readsPerPoint(gefs, [2, 1]), 3)
})

test('member lines split a read along either axis', () => {
  // (lead_time=3, member=2) and (member=2, lead_time=3) give the same lines
  assert.deepEqual(memberLines([1, 4, 2, 5, 3, 6], [3, 2], 0), [
    [1, 2, 3],
    [4, 5, 6],
  ])
  assert.deepEqual(memberLines([1, 2, 3, 4, 5, 6], [2, 3], 1), [
    [1, 2, 3],
    [4, 5, 6],
  ])
  assert.deepEqual(memberLines([1, 2], [2], 0), [[1, 2]])
  assert.deepEqual(
    lineMean([
      [1, NaN],
      [3, 4],
    ]),
    [2, 4],
  )
})

test('cachedStore reads each range once and evicts the oldest over budget', async () => {
  const calls = []
  const store = {
    get: async (key) => (calls.push(key), new Uint8Array(4)),
    getRange: async (key, range) => (
      calls.push(`${key}@${range.offset}`),
      new Uint8Array(range.length)
    ),
  }
  const cached = cachedStore(store, 10)
  await cached.getRange('/c/0', { offset: 0, length: 6 })
  await cached.getRange('/c/0', { offset: 0, length: 6 })
  await cached.get('/lat/c/0')
  assert.deepEqual(calls, ['/c/0@0', '/lat/c/0'])
  await cached.getRange('/c/0', { offset: 6, length: 6 }) // 16 bytes: the first range goes
  await cached.getRange('/c/0', { offset: 0, length: 6 })
  assert.deepEqual(calls, ['/c/0@0', '/lat/c/0', '/c/0@6', '/c/0@0'])
})
