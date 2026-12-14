import type { Feedstock } from '@/types/types'

export const CATALOG_URL =
  'https://nyu1.osn.mghpcc.org/leap-pangeo-pipeline/catalog/catalog.parquet'

// In order: a dataset's first domain sets its tint and dot.
const DOMAINS: Record<string, string> = {
  atmosphere: '#85a2f7',
  ocean: '#64b9c4',
  land: '#7eb36a',
  hydrology: '#bc85d9',
  carbon: '#ea9755',
  cryosphere: '#e587b6',
}
const KINDS = [
  'observations',
  'derived',
  'analysis',
  'reanalysis',
  'forecast',
  'simulation',
  'ML-ready',
]
export const SOURCES: Record<string, string> = {
  leap: 'LEAP',
  dynamical: 'dynamical.org',
  external: 'Other',
}
export const SORTS = {
  featured: 'LEAP first',
  az: 'A–Z',
  longest: 'Longest record',
} as const
export type Sort = keyof typeof SORTS

// Store formats. Only values some dataset has are shown.
const FORMATS = ['icechunk', 'zarr', 'netcdf', 'parquet', 'csv']
// The Format facet shows only once the catalog has tabular stores; zarr vs icechunk alone is no useful filter.
const TABULAR = ['parquet', 'csv']

const domainsOf = (tags: string[]) =>
  Object.keys(DOMAINS).filter((d) => tags.includes(d))

export const domainColor = (tags: string[]) =>
  DOMAINS[domainsOf(tags)[0]] ?? '#a9b4c4'

export const hasMap = (f: Feedstock) => f.stores.some((s) => s.viewer)

/** The virtual copy with a map of a dynamical.org dataset: `<slug>-virtual`, or one with a resolution in between (`<slug>-0-25-degree-virtual`). */
export const mappedCopy = (f: Feedstock, related: Feedstock[]) => {
  const copies = related.filter(
    (r) =>
      r.slug.startsWith(`${f.slug}-`) &&
      r.slug.endsWith('-virtual') &&
      hasMap(r),
  )
  return copies.find((r) => r.slug === `${f.slug}-virtual`) ?? copies[0]
}

/** The native store of a dynamical.org virtual copy, chunked for series at a point: the longest related slug that prefixes it. */
export const nativeCopy = (f: Feedstock, related: Feedstock[]) =>
  f.slug.endsWith('-virtual')
    ? related
        .filter(
          (r) =>
            !r.slug.endsWith('-virtual') && f.slug.startsWith(`${r.slug}-`),
        )
        .sort((a, b) => b.slug.length - a.slug.length)[0]
    : undefined

export const compareTitles = (a: { title: string }, b: { title: string }) =>
  a.title.localeCompare(b.title, 'en')

const capitalize = (s: string) => s && s[0].toUpperCase() + s.slice(1)

/* Facets */

export type Facet = 'domain' | 'kind' | 'source' | 'format' | 'map'

export const FACETS: { key: Facet; label: string; values: string[] }[] = [
  { key: 'domain', label: 'Domain', values: Object.keys(DOMAINS) },
  { key: 'kind', label: 'Kind', values: KINDS },
  { key: 'source', label: 'Source', values: Object.keys(SOURCES) },
  { key: 'format', label: 'Format', values: FORMATS },
  { key: 'map', label: 'Map', values: ['yes'] },
]

export const facetLabel = (facet: Facet, value: string) =>
  facet === 'source'
    ? SOURCES[value]
    : facet === 'map'
      ? 'Has map'
      : capitalize(value)

const facetValues: Record<Facet, (f: Feedstock) => string[]> = {
  domain: (f) => domainsOf(f.tags ?? []),
  kind: (f) => KINDS.filter((k) => f.tags?.includes(k)),
  source: (f) => [f.origin],
  format: (f) => FORMATS.filter((v) => f.stores.some((s) => s.format === v)),
  map: (f) => (hasMap(f) ? ['yes'] : []),
}

/* View: everything a shared url restores */

export interface View extends Record<Facet, string[]> {
  q: string
  sort: Sort
  group: boolean
  layout: 'cards' | 'rows'
  /** Model names of the expanded groups. */
  open: string[]
}

export const parseView = (search: string): View => {
  const p = new URLSearchParams(search)
  const picked = (facet: Facet) =>
    FACETS.find((f) => f.key === facet)!.values.filter((v) =>
      p.getAll(facet).includes(v),
    )
  const sort = p.get('sort') ?? ''
  return {
    q: p.get('q') ?? '',
    domain: picked('domain'),
    kind: picked('kind'),
    source: picked('source'),
    format: picked('format'),
    map: picked('map'),
    sort: Object.hasOwn(SORTS, sort) ? (sort as Sort) : 'featured',
    group: p.get('group') !== '0',
    layout: p.get('view') === 'rows' ? 'rows' : 'cards',
    open: [...new Set(p.getAll('open'))],
  }
}

export const formatView = (view: View): string => {
  const p = new URLSearchParams()
  if (view.q) p.set('q', view.q)
  for (const { key } of FACETS) view[key].forEach((v) => p.append(key, v))
  if (view.sort !== 'featured') p.set('sort', view.sort)
  if (!view.group) p.set('group', '0')
  if (view.layout === 'rows') p.set('view', 'rows')
  view.open.forEach((m) => p.append('open', m))
  const s = p.toString()
  return s && `?${s}`
}

export const clearedFilters = {
  q: '',
  domain: [],
  kind: [],
  source: [],
  format: [],
  map: [],
}

const isSearching = (view: View) => view.q.trim() !== ''

/** A search or a filter hides part of the catalog. */
export const isNarrowed = (view: View) =>
  isSearching(view) || FACETS.some(({ key }) => view[key].length > 0)

export const toggle = (list: string[], value: string) =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value]

// Abbreviations a search should also read as the full term.
const ALIASES: Record<string, string[]> = {
  sst: ['sea surface temperature'],
  sss: ['sea surface salinity'],
  ssh: ['sea surface height'],
  slp: ['sea level pressure'],
  mslp: ['mean sea level pressure'],
  t2m: ['2m temperature', 'temperature 2m', '2 metre temperature'],
  precip: ['precipitation'],
  pr: ['precipitation'],
  chl: ['chlorophyll'],
  co2: ['carbon dioxide'],
  pco2: ['partial pressure of carbon dioxide', 'carbon dioxide'],
  swe: ['snow water equivalent'],
  sic: ['sea ice concentration'],
  aod: ['aerosol optical depth'],
  lai: ['leaf area index'],
  olr: ['outgoing longwave radiation'],
}

// Lowercase words separated by single spaces, with a leading space so ' word' marks a word start.
const normalize = (s: string) =>
  ` ${s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()}`

// Weight of a match in each group of fields: a title hit outranks a variable hit.
const FIELDS: [number, (f: Feedstock) => (string | undefined)[]][] = [
  [3, (f) => [f.title, f.modelName, f.slug]],
  [
    2,
    (f) => [
      f.summary,
      SOURCES[f.origin],
      ...(f.tags ?? []),
      ...f.provenance.providers.map((p) => p.name),
    ],
  ],
  [1, (f) => [f.description]],
  [0.5, (f) => f.variables ?? []],
]

/** Sum over query words of each word's best field weight (a quarter for prefix-only hits); 0 if a word misses, 1 for no query. */
const searchScore = (f: Feedstock, q: string): number => {
  const words = normalize(q).split(' ').filter(Boolean)
  if (words.length === 0) return 1
  const texts = FIELDS.map(([weight, of]) => ({
    weight,
    // Trailing space so ' term ' marks a whole-word hit.
    text: `${normalize(of(f).filter(Boolean).join(' '))} `,
  }))
  let total = 0
  for (const [i, w] of words.entries()) {
    // A name may be typed with a space ("era 5"), so a word also matches joined to its neighbor.
    const joined = [words[i - 1] + w, w + words[i + 1]].slice(
      i === 0 ? 1 : 0,
      i === words.length - 1 ? 1 : 2,
    )
    const terms = [w, ...joined, ...(ALIASES[w] ?? [])].map(normalize)
    // A whole-word hit counts fully; a prefix-only hit ("sea" in "seasonal") counts a quarter.
    const best = Math.max(
      0,
      ...texts.map(({ weight, text }) =>
        terms.some((t) => text.includes(`${t} `))
          ? weight
          : terms.some((t) => text.includes(t))
            ? weight / 4
            : 0,
      ),
    )
    if (best === 0) return 0
    total += best
  }
  return total
}

/** OR inside a facet, AND across facets and search words. Words match from their start. */
export const matches = (f: Feedstock, view: View, skip?: Facet): boolean =>
  searchScore(f, view.q) > 0 &&
  FACETS.every(
    ({ key }) =>
      key === skip ||
      view[key].length === 0 ||
      facetValues[key](f).some((v) => view[key].includes(v)),
  )

/** Facet values that some dataset has, counted without the facet's own selection. */
export const facetCounts = (feedstocks: Feedstock[], view: View) =>
  FACETS.filter(
    ({ key }) =>
      key !== 'format' ||
      feedstocks.some((f) =>
        f.stores.some((s) => TABULAR.includes(s.format ?? '')),
      ),
  ).map((facet) => {
    const of = facetValues[facet.key]
    const matched = feedstocks.filter((f) => matches(f, view, facet.key))
    return {
      ...facet,
      values: facet.values
        .filter((v) => feedstocks.some((f) => of(f).includes(v)))
        .map((value) => ({
          value,
          count: matched.filter((f) => of(f).includes(value)).length,
        })),
    }
  })

/* Entries: one dataset, or the datasets of one model */

export interface Entry {
  title: string
  items: Feedstock[]
}

const duration = ({ items }: Entry) => {
  const spans = items.filter((f) => f.start && f.end)
  if (spans.length === 0) return -1
  return (
    Math.max(...spans.map((f) => Date.parse(f.end!))) -
    Math.min(...spans.map((f) => Date.parse(f.start!)))
  )
}

const sorters: Record<Sort, (view: View) => (a: Entry, b: Entry) => number> = {
  az: () => compareTitles,
  longest: () => (a, b) => duration(b) - duration(a) || compareTitles(a, b),
  featured: (view) => {
    // Featured datasets lead only in a search; the home page already shows them above the list.
    // Otherwise LEAP, then other, then dynamical.org; inside each, map first, then data-map thumbnail.
    const rank = ({ items }: Entry) =>
      Math.min(
        ...items.map(
          (f) =>
            (isSearching(view) ? f.featured : undefined) ??
            1e6 +
              4 * ['leap', 'external', 'dynamical'].indexOf(f.origin) +
              (hasMap(f) ? 0 : 2) +
              (f.thumbnailIsMap ? 0 : 1),
        ),
      )
    // While searching, better matches come first; featured rank breaks ties.
    const score = ({ items }: Entry) =>
      Math.max(...items.map((f) => searchScore(f, view.q)))
    return (a, b) =>
      score(b) - score(a) || rank(a) - rank(b) || compareTitles(a, b)
  },
}

export const toEntries = (feedstocks: Feedstock[], view: View): Entry[] => {
  const groups = new Map<string, Feedstock[]>()
  for (const f of feedstocks) {
    const key = view.group && f.modelName ? `model ${f.modelName}` : f.slug
    groups.set(key, [...(groups.get(key) ?? []), f])
  }
  return [...groups.values()]
    .map((items) => ({
      title: items.length > 1 ? items[0].modelName! : items[0].title,
      items: items.sort(compareTitles),
    }))
    .sort(sorters[view.sort](view))
}

/* Text */

const latitude = (y: number) =>
  `${Math.abs(Math.round(y))}°${y < 0 ? 'S' : 'N'}`

export const coverage = (f: Feedstock): string => {
  if (f.spatialDomain) return f.spatialDomain
  if (f.coverage) return capitalize(f.coverage)
  const [w, s, e, n] = f.bbox
  // A whole-globe box without dates is the build's placeholder.
  if (w === -180 && s === -90 && n === 90 && !f.start) return ''
  if (e - w < 350) return 'Regional'
  return n - s >= 130 ? 'Global' : `${latitude(s)} to ${latitude(n)}`
}

export const resolution = (f: Feedstock): string =>
  (f.spatialResolution ?? '')
    .replace(/ degrees?/g, '°')
    .replace(/ \(~[^)]*\)/g, '')
    .replace(/^[\d-]+ hours: (.*), [\d-]+ hours: (.*)$/, '$1 then $2')

export const frequency = (f: Feedstock): string =>
  (f.timeResolution ?? '')
    .replace(/^Forecasts initialized /, '')
    .replace(/^every (1 hours|hour)$|^1 hour$/, 'hourly')
    .replace(/^1 day$/, 'daily')
    .replace(/^(\d+)\.0 /, '$1 ')

const dates = ({ start, end, ongoing }: Feedstock): string => {
  if (!start || !end) return ''
  const [a, b] = [start, end].map((d) => Number(d.slice(0, 4)))
  if (a < 1000) return a === b ? `model year ${a}` : `model years ${a}–${b}`
  if (ongoing) return `${a}–present`
  return a === b ? `${a}` : `${a}–${b}`
}

/** Full dates, for the dataset's own page. */
export const timeRange = (f: Feedstock): string => {
  if (!f.start || !f.end || Number(f.start.slice(0, 4)) < 1000) return dates(f)
  const end = f.ongoing ? 'present' : f.end.slice(0, 10)
  const start = f.start.slice(0, 10)
  return start === end ? start : `${start} to ${end}`
}

// Lines wrap between parts, not inside them ("3 km").
const line = (parts: string[]) =>
  parts
    .filter(Boolean)
    // Keep each part together, but allow a break after a comma in a long part.
    .map((part) => part.replaceAll(' ', '\u00a0').replaceAll(',\u00a0', ', '))
    .join('\u00a0· ')

// line() must run once: it turns spaces inside parts into no-break spaces.
export const memberSpec = (f: Feedstock, before: string[] = []) =>
  line([...before, resolution(f), frequency(f), dates(f)])

export const entrySpec = ({ items }: Entry): string => {
  if (items.length === 1) return memberSpec(items[0], [coverage(items[0])])
  const places = new Set(items.map(coverage))
  const resolutions = [...new Set(items.map(resolution))].join(', ')
  const years = items.flatMap((f) => f.start?.slice(0, 4) ?? []).sort()
  return line([
    `${items.length} datasets`,
    places.size === 1 ? [...places][0] : '',
    resolutions.length < 26 ? resolutions : '',
    years.length ? `from ${years[0]}` : '',
  ])
}

/** Title without the model name, for use under a heading that has it. */
export const memberName = ({ title, modelName }: Feedstock): string => {
  const rest =
    modelName && title.startsWith(modelName) && title.slice(modelName.length)
  return rest && /^[ ,]/.test(rest)
    ? capitalize(rest.replace(/^[ ,]+/, ''))
    : title
}

const PLURALS: Record<string, string> = {
  analysis: 'analyses',
  reanalysis: 'reanalyses',
  forecast: 'forecasts',
}

/** A group's own summary when its members share one; otherwise what kinds of data it holds, not one member's summary. */
export const entrySummary = ({ title, items }: Entry): string => {
  const summaries = new Set(items.map((f) => f.summary))
  if (summaries.size === 1) return items[0].summary
  const kinds = KINDS.filter((k) => items.some((f) => f.tags?.includes(k))).map(
    (k) => PLURALS[k] ?? k,
  )
  const what = kinds.length
    ? kinds.length === 1
      ? kinds[0]
      : `${kinds.slice(0, -1).join(', ')} and ${kinds.at(-1)}`
    : 'datasets'
  // Members often share the model's full name: "... from the Global Forecast System (GFS) operated by NOAA NWS NCEP."
  const first = items[0].summary
  const tail = [...first.matchAll(/ from /g)]
    .map((m) => first.slice(m.index))
    .find((t) => items.every((f) => f.summary.endsWith(t)))
  return `${capitalize(what)}${tail ?? ` from ${title}.`}`
}
