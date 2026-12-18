const MS: Record<string, number> = {
  nanosecond: 1e-6,
  microsecond: 1e-3,
  millisecond: 1,
  second: 1e3,
  minute: 6e4,
  hour: 36e5,
  day: 864e5,
}
const CALENDARS = ['standard', 'gregorian', 'proleptic_gregorian']

/** ISO dates of a CF time coordinate, or undefined when JavaScript dates cannot express it. */
export const cfDates = (
  values: ArrayLike<number | bigint>,
  units: unknown,
  calendar: unknown = 'standard',
): string[] | undefined => {
  const [, unit, base] = String(units).match(/^(\w+?)s? since (.+)$/) ?? []
  const [, date, time] =
    base?.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2})?))?/) ?? []
  const origin = Date.parse(`${date}T${time ?? '00:00'}Z`)
  if (
    !(unit in MS) ||
    Number.isNaN(origin) ||
    !CALENDARS.includes(String(calendar))
  )
    return undefined
  const isos = Array.from(values, (v) => {
    const t = new Date(origin + Number(v) * MS[unit])
    return Number.isNaN(t.getTime()) ? '' : t.toISOString()
  })
  // Hours on every label once any step is off midnight, so hourly data at 00:00 does not read as daily.
  const subDaily = isos.some((iso) => iso && iso.slice(11, 16) !== '00:00')
  return isos.map((iso) =>
    !iso
      ? ''
      : subDaily
        ? iso.slice(0, 16).replace('T', ' ')
        : iso.slice(0, 10),
  )
}

/** Hour offsets (`+6 h`) of a duration coordinate such as a forecast lead time, or undefined if `units` is not a time unit. */
export const cfDurations = (
  values: ArrayLike<number | bigint>,
  units: unknown,
): string[] | undefined => {
  const ms = MS[String(units).replace(/s$/, '')]
  if (!ms) return undefined
  return Array.from(
    values,
    (v) => `+${+((Number(v) * ms) / 36e5).toFixed(2)} h`,
  )
}

/** 2nd to 98th percentile of the finite values; undefined when there is no spread. */
export const dataRange = (values: number[]): [number, number] | undefined => {
  const finite = Float64Array.from(values.filter(Number.isFinite)).sort()
  const at = (q: number) => finite[Math.round(q * (finite.length - 1))]
  return at(0.02) < at(0.98) ? [at(0.02), at(0.98)] : undefined
}

/** Zero to the 98th percentile of the wet cells: most cells are dry, which would pull a plain percentile near zero.
 * Same as rain_max in scripts/build_thumbnails.py. */
export const rainRange = (values: number[]): [number, number] | undefined => {
  const trace = Math.max(0.01 * (dataRange(values)?.[1] ?? 0), 0)
  const wet = Float64Array.from(
    values.filter((v) => Number.isFinite(v) && v > trace),
  ).sort()
  return wet.length ? [0, wet[Math.round(0.98 * (wet.length - 1))]] : undefined
}

// Mercator maps stop at 85 degrees.
export const mapBounds = ([w, s, e, n]: number[]): [
  [number, number],
  [number, number],
] => [
  [w, Math.max(s, -85)],
  [e, Math.min(n, 85)],
]

/** The box shrunk around its centre to hold at most `max` of `cells` grid cells. */
export const sampleBox = (
  [[w, s], [e, n]]: [[number, number], [number, number]],
  cells: number,
  max: number,
): number[][] => {
  const f = Math.min(1, Math.sqrt(max / cells)) / 2
  const [x, y, dx, dy] = [(w + e) / 2, (s + n) / 2, (e - w) * f, (n - s) * f]
  return [
    [x - dx, y - dy],
    [x + dx, y - dy],
    [x + dx, y + dy],
    [x - dx, y + dy],
    [x - dx, y - dy],
  ]
}

/**
 * A flat ring along the diagonal of the part of `view` inside `data`, or undefined when they do not meet. A
 * zarr-layer query reads the whole box around its ring but returns only the cells inside, so this loads the
 * view's chunks and extracts almost nothing.
 * shortcut: on a 0-360 longitude grid only the part east of 0 is read. Split the ring at 0 if such a store has
 * more than one chunk across; grace-tws has one.
 */
export const viewDiagonal = (
  [[vw, vs], [ve, vn]]: number[][],
  [[dw, ds], [de, dn]]: number[][],
): number[][] | undefined => {
  const [w, s, e, n] = [
    Math.max(vw, dw),
    Math.max(vs, ds),
    Math.min(ve, de),
    Math.min(vn, dn),
  ]
  if (w >= e || s >= n) return undefined
  return [
    [w, s],
    [e, n],
    [w, s],
  ]
}

/** Missing-data value; xarray writes it to zarr v3 as the base64 of a float64. */
export const fillValue = (attr: unknown): number | undefined => {
  if (typeof attr === 'number') return attr
  if (typeof attr !== 'string' || !/^[A-Za-z0-9+/]{11}=$/.test(attr)) return
  const bytes = Uint8Array.from(atob(attr), (c) => c.charCodeAt(0))
  const value = new DataView(bytes.buffer).getFloat64(0, true)
  return Number.isNaN(value) ? undefined : value
}

/* Colormaps */

// Eleven stops each of the matplotlib and cmocean maps the dataset cards use.
const COLORMAPS = {
  RdBu_r:
    '053061 2065ab 4393c3 90c4dd d1e5f0 f7f6f6 fddbc7 f3a481 d6604d b1182b 67001f',
  'cmo.thermal':
    '042333 0f326a 40349f 674396 8b538d b15f82 d66c6c f3824d fca63c f7d045 e8fa5b',
  'cmo.solar':
    '331418 521e22 732724 8f341f a54a17 b66413 c47f15 cf9c1d d8ba2a dedb3a e1fd4b',
  RdYlBu_r:
    '313695 4574b3 74add1 aad8e9 e0f3f8 fffebe fee090 fdad60 f46d43 d62f27 a50026',
  PRGn: '40004b 752982 9970ab c1a4ce e7d4e8 f6f7f6 d9f0d3 a5da9f 5aae61 1a7736 00441b',
  twilight:
    'e2d9e2 a6bfca 6d90c0 5f58b0 531e7c 2f1436 64194b 9f3c50 c0755e d0b39e e2d9e2',
  BrBG: '543005 8b500a bf812d dec17b f6e8c3 f4f5f5 c7eae5 7fccc0 35978f 01655d 003c30',
  magma:
    '000004 140e36 3b0f70 641a80 8c2981 b73779 de4968 f7705c fe9f6d fecf92 fcfdbf',
  YlGnBu:
    'ffffd9 f1faba d6efb3 abdeb7 73c8bd 40b5c4 2498c1 2072b1 234da0 1f2f87 081d58',
  // Its 0.1 to 0.7 span, as on the cards: the ends vanish on a light or dark background.
  'cmo.rain':
    'ded3c9 d6c3ac c3b791 a9af85 8ea67c 739d75 55956f 318b6e 147f6e 04726e 08636b',
  Greys_r:
    '000000 1d1d1d 404040 5f5f5f 7a7a7a 979797 b5b5b5 cecece e2e2e2 f3f3f3 ffffff',
  'cmo.algae':
    'd7f9d0 b8e3ac 96cd8a 72bb6c 44a855 129450 097d4b 156641 1a5034 183a25 122414',
  'cmo.haline':
    '2a186c 2927a2 0d4e96 18668c 2d7c89 3c9387 4aaa81 65c172 94d35d d0e06d fdef9a',
  YlGn: 'ffffe5 f9fdc2 e5f5ac c8e99b a2d88a 77c679 4cb063 2f934d 15793e 006034 004529',
  'cmo.topo':
    '281a2c 41407a 407598 51a7a3 92d8a4 0d2514 27511e 6e713c b3913f d8c38b f9fde4',
  viridis:
    '440154 482475 414487 355f8d 2a788e 21918c 22a884 44bf70 7ad151 bddf26 fde725',
}

// Same order and words as CMAP_RULES in scripts/build_thumbnails.py, so a map matches its card.
const COLORMAP_RULES: [string[], keyof typeof COLORMAPS][] = [
  // One-way radiation is never negative, so it comes before the zero-centered 'flux'.
  [['ward_long_wave', 'ward_short_wave', 'downward_solar'], 'cmo.solar'],
  [
    ['fgco2', 'flux', 'lwe_thickness', 'anomal', 'wind_u', 'u_component'],
    'RdBu_r',
  ],
  [['wind_v', 'v_component'], 'PRGn'],
  [['wind_direction'], 'twilight'],
  [['sst', 'surface_temp', 'theta'], 'cmo.thermal'],
  [['sw_down', 'solar'], 'cmo.solar'],
  [['dew_point'], 'BrBG'],
  [['wind_speed', 'wind_gust'], 'magma'],
  [['temp', 'tas', 't2m'], 'RdYlBu_r'],
  [
    [
      'vapour',
      'precipitable',
      'column_water',
      'hurs',
      'humid',
      'soil_moisture',
    ],
    'YlGnBu',
  ],
  [['precip', 'rain'], 'cmo.rain'],
  [['cloud_cover'], 'Greys_r'],
  [['chl', 'biomass'], 'cmo.algae'],
  [['salt', 'sss', 'salinity'], 'cmo.haline'],
  [['lai', 'vod', 'gpp', 'reco', 'ndvi', 'lcspp'], 'YlGn'],
  [['elev', 'dem', 'orography'], 'cmo.topo'],
]

export const colormapName = (variable: string) => {
  const name = variable.toLowerCase()
  const rule = COLORMAP_RULES.find(([words]) =>
    words.some((w) => name.includes(w)),
  )
  return rule?.[1] ?? 'viridis'
}

export type ColormapName = keyof typeof COLORMAPS
export const COLORMAP_NAMES = Object.keys(COLORMAPS) as ColormapName[]

export const colorsOf = (name: ColormapName): string[] =>
  COLORMAPS[name].split(' ').map((hex) => `#${hex}`)

export const colormapFor = (variable: string): string[] =>
  colorsOf(colormapName(variable))

/** The range to draw a variable with: centered on zero when its colormap is diverging, 0 to 360 when it is cyclic. */
export const colorRange = (
  variable: string,
  [lo, hi]: [number, number],
): [number, number] => {
  const cmap = colormapName(variable)
  if (cmap === 'twilight') return [0, 360]
  if (cmap !== 'RdBu_r' && cmap !== 'PRGn') return [lo, hi]
  const max = Math.max(Math.abs(lo), Math.abs(hi))
  return [-max, max]
}
