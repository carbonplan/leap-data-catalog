/** @jsxImportSource theme-ui */
import { ExternalLink } from '@/components/external-link'
import { FeedstockDetail, Link, Store } from '@/types/types'
import {
  coverage,
  frequency,
  hasMap,
  mappedCopy,
  nativeCopy,
  resolution,
  timeRange,
} from '@/utils/listing'
import NextLink from 'next/link'
import { ReactNode } from 'react'
import { Cite } from './cite'

const licenseOf = ({ provenance }: FeedstockDetail) => {
  const { license, license_link: link } = provenance
  if (!link?.url) return license || 'Not stated'
  return <ExternalLink href={link.url}>{license || link.title}</ExternalLink>
}

const lines = (nodes: ReactNode[]) =>
  nodes.length > 0 &&
  nodes.map((node, i) => (
    <span key={i} sx={{ display: 'block' }}>
      {node}
    </span>
  ))

const linkOf = ({ label, url }: Partial<Link> & { label: string }) =>
  url ? <ExternalLink href={url}>{label}</ExternalLink> : label

const formatsOf = (stores: Store[]) => [
  ...new Set(stores.map((s) => `${s.virtual ? 'virtual ' : ''}${s.format}`)),
]

const FOR_MAPS = 'For maps: one time step over a wide area'
const FOR_SERIES = 'For time series: long series over a small area'

// From the store flags. dynamical.org keeps its two layouts as two datasets, so each links to the other.
const chunkingOf = (feedstock: FeedstockDetail) => {
  const { stores, related } = feedstock
  const native = nativeCopy(feedstock, related)
  const mapped = hasMap(feedstock) ? undefined : mappedCopy(feedstock, related)
  const inCopy = (text: string, slug: string, name: string) => (
    <>
      {text}, in the <NextLink href={`/feedstock/${slug}`}>{name}</NextLink>
    </>
  )
  return lines(
    [
      hasMap(feedstock) && FOR_MAPS,
      mapped && inCopy(FOR_MAPS, mapped.slug, 'virtual copy'),
      (stores.some((s) => s.timeseries) || mapped) && FOR_SERIES,
      native && inCopy(FOR_SERIES, native.slug, 'native copy'),
    ].filter(Boolean),
  )
}

export const Facts = ({ feedstock }: { feedstock: FeedstockDetail }) => {
  const { provenance, maintainers, source, docs } = feedstock
  const facts: [string, ReactNode][] = [
    ['Coverage', coverage(feedstock)],
    ['Resolution', resolution(feedstock)],
    ['Frequency', frequency(feedstock)],
    ['Time range', timeRange(feedstock)],
    [
      'Format',
      <>
        {formatsOf(feedstock.stores).join(', ')}
        {feedstock.stores.some((s) => s.virtual) && (
          <span sx={{ display: 'block', color: 'secondary', fontSize: 1 }}>
            <ExternalLink href='https://virtualizarr.readthedocs.io'>
              Virtual
            </ExternalLink>
            : opens like any Zarr or Icechunk store, but reads chunks from the
            original NetCDF or GRIB files.
          </span>
        )}
        {feedstock.stores.some((s) => s.pyramid) && (
          <span sx={{ display: 'block', color: 'secondary', fontSize: 1 }}>
            Pyramid: the map store keeps lower-resolution copies in groups 1, 2,
            ..., with full resolution in group 0.
          </span>
        )}
      </>,
    ],
    ['Chunking', chunkingOf(feedstock)],
    ['Version', feedstock.version],
    ['License', licenseOf(feedstock)],
    ['Citation', <Cite key='cite' feedstock={feedstock} />],
    [
      'Providers',
      lines(
        provenance.providers.map((p) => (
          <>
            {linkOf({ label: p.name, url: p.url })}
            {p.roles?.length ? ` (${p.roles.join(', ')})` : ''}
          </>
        )),
      ),
    ],
    [
      'Contact',
      lines(
        maintainers.map((m) =>
          linkOf({
            label: m.name,
            url: m.github && `https://github.com/${m.github}`,
          }),
        ),
      ),
    ],
    ['Source', source && linkOf(source)],
    ['Docs', lines(docs.map(linkOf))],
    [
      'Catalog',
      <ExternalLink
        key='stac-map'
        href={`https://developmentseed.org/stac-map/?href=${encodeURIComponent(feedstock.catalogUrl)}`}
      >
        Open in stac-map
      </ExternalLink>,
    ],
    ['Dataset id', feedstock.slug],
  ]
  return (
    <dl sx={{ m: 0 }}>
      {facts
        .filter(([, value]) => value)
        .map(([name, value]) => (
          <div
            key={name}
            sx={{
              display: 'grid',
              gridTemplateColumns: '90px minmax(0, 1fr)',
              gap: '12px',
              py: '9px',
              borderBottom: '1px solid',
              borderColor: 'line',
              fontSize: '14.5px',
            }}
          >
            <dt sx={{ color: 'secondary' }}>{name}</dt>
            <dd sx={{ m: 0, overflowWrap: 'anywhere' }}>{value}</dd>
          </div>
        ))}
    </dl>
  )
}
