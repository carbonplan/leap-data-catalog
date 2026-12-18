import {
  Cube,
  Feedstock,
  FeedstockDetail,
  Maintainer,
  Provider,
  Store,
} from '@/types/types'
import { CATALOG_URL, compareTitles, domainColor } from '@/utils/listing'
import { getThumbnail } from '@/utils/thumbnail'
import { parquetReadObjects } from 'hyparquet'

// hyparquet fills every key of a union struct, so absent assets and fields are null.
type Nullable<T> = { [K in keyof T]: T[K] | null }

interface StacAsset {
  href: string
  title?: string
  type?: string
  roles?: string[]
  alternate?: { [scheme: string]: { href: string } | null }
  'leap:group'?: string
  'leap:virtual'?: boolean
  'leap:containers'?: string[]
  'leap:viewer'?: boolean
  'leap:pyramid'?: boolean
  'leap:timeseries'?: boolean
  'leap:zarr_format'?: number
  'leap:dynamical_id'?: string
}

interface StacLink {
  rel: string
  href: string
  title?: string | null
}

interface StacItem {
  id: string
  title: string
  description: string
  keywords?: string[] | null
  license?: string | null
  providers?: Nullable<Provider>[] | null
  links?: StacLink[] | null
  assets: Record<string, Nullable<StacAsset> | null>
  bbox: { xmin: number; ymin: number; xmax: number; ymax: number }
  start_datetime?: Date | null
  end_datetime?: Date | null
  'leap:license_text'?: string | null
  'leap:source': string
  'leap:summary'?: string | null
  'leap:featured'?: bigint | null
  'leap:model_name'?: string | null
  'leap:coverage'?: string | null
  'leap:spatial_domain'?: string | null
  'leap:mask'?: 'land' | 'ocean' | null
  'leap:model_groups'?: boolean | null
  'leap:spatial_resolution'?: string | null
  'leap:time_resolution'?: string | null
  'leap:ongoing'?: boolean | null
  'leap:temporal_unknown'?: boolean | null
  'leap:attribution'?: string | null
  'leap:version'?: string | null
  'leap:maintainers'?: Nullable<Maintainer>[] | null
  'leap:cube'?: string | null
}

// Media types as scripts/build_catalog.py MEDIA writes them.
const formatOf = (type?: string | null): Store['format'] =>
  (['icechunk', 'netcdf', 'csv', 'parquet'] as const).find((f) =>
    type?.includes(f),
  ) ?? 'zarr'

function toStore(key: string, asset: Nullable<StacAsset>): Store {
  const native = Object.values(asset.alternate ?? {}).find(Boolean)?.href
  return {
    id: key,
    name: asset.title || key,
    url: asset.href!,
    nativeUrl: native || asset.href!,
    format: formatOf(asset.type),
    group: asset['leap:group'] ?? undefined,
    virtual: asset['leap:virtual'] ?? false,
    containers: asset['leap:containers'] ?? undefined,
    viewer: asset['leap:viewer'] ?? false,
    pyramid: asset['leap:pyramid'] ?? false,
    timeseries: asset['leap:timeseries'] ?? false,
    zarrFormat: asset['leap:zarr_format'] ?? undefined,
    dynamicalId: asset['leap:dynamical_id'] ?? undefined,
  }
}

const rank = (item: StacItem) =>
  item['leap:featured'] == null ? undefined : Number(item['leap:featured'])

// Featured first, then A-Z: photos cycle in this order, so the featured ones differ.
const byRank = (a: StacItem, b: StacItem) =>
  (rank(a) ?? Infinity) - (rank(b) ?? Infinity) || compareTitles(a, b)

// dynamical.org's note on minimum package versions, which the snippets' `pip install -U` line covers.
const CLIENT_NOTE = /\s*Note: `dynamical-catalog[^\n]*/
// Sentences about dynamical.org's notebooks, which the pages here do not link.
const NOTEBOOK_NOTE =
  /\s*The (example notebook|\[quickstart notebook\]).*?\.(?=\s|$)/g

const toLink = (l: StacLink) => ({ label: l.title || l.rel, url: l.href })

function licenseLink(item: StacItem, link?: StacLink) {
  if (link) return { title: link.title || 'License', url: link.href }
  // "other" is the STAC value for a license without an SPDX id.
  return item.license && item.license !== 'other'
    ? {
        title: item.license,
        url: `https://spdx.org/licenses/${item.license}`,
      }
    : undefined
}

const variableTerms = (item: StacItem): string[] => {
  const cubes = Object.values(
    JSON.parse(item['leap:cube'] ?? '{}') as Record<string, Cube>,
  )
  const vars = cubes.flatMap((c) => Object.entries(c['cube:variables'] ?? {}))
  return [...new Set(vars.flatMap(([name, v]) => [name, v.long_name ?? '']))]
}

function toFeedstock(
  item: StacItem,
  catalogUrl: string,
  index: number,
): Feedstock {
  const links = item.links ?? []
  const license = links.find((l) => l.rel === 'license')
  const stores = Object.entries(item.assets)
    .filter(([, a]) => a?.href && !a.roles?.includes('thumbnail'))
    .map(([key, a]) => toStore(key, a!))
  const known = !item['leap:temporal_unknown']

  return {
    slug: item.id,
    title: item.title,
    summary: item['leap:summary'] ?? item.description,
    description: item.description
      .replace(CLIENT_NOTE, '')
      .replace(NOTEBOOK_NOTE, ''),
    origin: item['leap:source'],
    featured: rank(item),
    modelName: item['leap:model_name'] ?? undefined,
    coverage: item['leap:coverage'] ?? undefined,
    spatialDomain: item['leap:spatial_domain'] ?? undefined,
    mask: item['leap:mask'] ?? undefined,
    modelGroups: item['leap:model_groups'] ?? false,
    spatialResolution: item['leap:spatial_resolution'] ?? undefined,
    timeResolution: item['leap:time_resolution'] ?? undefined,
    start: (known && item.start_datetime?.toISOString()) || undefined,
    end: (known && item.end_datetime?.toISOString()) || undefined,
    ongoing: item['leap:ongoing'] ?? false,
    bbox: [item.bbox.xmin, item.bbox.ymin, item.bbox.xmax, item.bbox.ymax],
    tags: item.keywords ?? [],
    variables: variableTerms(item),
    provenance: {
      providers: (item.providers ?? []).map((p) => ({
        name: p.name!,
        description: p.description ?? undefined,
        roles: p.roles ?? undefined,
        url: p.url ?? undefined,
      })),
      license:
        (item.license === 'other' ? item['leap:license_text'] : item.license) ??
        '',
      license_link: licenseLink(item, license),
    },
    stores,
    catalogUrl,
    color: domainColor(item.keywords ?? []),
    thumbnail: item.assets.thumbnail?.href ?? getThumbnail(index),
    thumbnailIsMap: !!item.assets.thumbnail?.href,
    thumbnailDark: item.assets['thumbnail-dark']?.href ?? undefined,
  }
}

const toDetail = (
  item: StacItem,
  feedstock: Feedstock,
  all: Feedstock[],
): FeedstockDetail => {
  const linksOf = (rel: string) =>
    (item.links ?? []).filter((l) => l.rel === rel).map(toLink)
  return {
    ...feedstock,
    cubes: JSON.parse(item['leap:cube'] ?? '{}') as Record<string, Cube>,
    attribution: item['leap:attribution'] ?? undefined,
    version: item['leap:version'] ?? undefined,
    maintainers: (item['leap:maintainers'] ?? []).map((m) => ({
      name: m.name!,
      github: m.github ?? undefined,
    })),
    citations: linksOf('cite-as'),
    docs: linksOf('about'),
    source: linksOf('via')[0],
  }
}

async function load() {
  const url = process.env.CATALOG_URL || CATALOG_URL

  try {
    // The file is small (~310 KB): fetch it whole so Next caches it for an hour.
    const res = await fetch(url, { next: { revalidate: 3600 } })
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
    const file = await res.arrayBuffer()
    const items = (await parquetReadObjects({ file })) as StacItem[]
    items.sort(byRank)
    return {
      items,
      feedstocks: items.map((item, i) => toFeedstock(item, url, i)),
    }
  } catch (error) {
    throw new Error(`Failed to fetch feedstocks from ${url}: ${error}`)
  }
}

export const getFeedstocks = async (): Promise<Feedstock[]> =>
  (await load()).feedstocks

export const getFeedstockDetail = async (
  slug: string,
): Promise<FeedstockDetail | undefined> => {
  const { items, feedstocks } = await load()
  const i = feedstocks.findIndex((f) => f.slug === slug)
  return i < 0 ? undefined : toDetail(items[i], feedstocks[i], feedstocks)
}
