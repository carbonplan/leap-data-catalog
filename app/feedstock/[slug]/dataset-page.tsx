/** @jsxImportSource theme-ui */
'use client'

import { CodeBlock } from '@/components/code-block'
import { Badges, badgeSx, MapBadge } from '@/components/entry-parts'
import {
  controlSx,
  headingSx,
  labelSx,
  plainListSx,
  specSx,
  wrapSx,
} from '@/components/styles'
import { FeedstockDetail, Link as DataLink } from '@/types/types'
import { inlineParts } from '@/utils/inline'
import {
  facetLabel,
  hasMap,
  mappedCopy,
  nativeCopy,
  memberName,
  memberSpec,
} from '@/utils/listing'
import { openSnippet, viewSnippet, type MapView } from '@/utils/snippet'
import { openedFromList } from '@/utils/use-view'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ReactNode, useDeferredValue, useState } from 'react'
import { DataViewer } from './data-viewer'
import { ExternalLink, Facts, licenseOf } from './facts'
import { Variables } from './variables'

const listSx = {
  ...plainListSx,
  display: 'grid',
  gap: '7px',
  fontSize: '14.5px',
}
const citeSx = {
  m: 0,
  px: 3,
  py: '14px',
  bg: 'hinted',
  fontSize: '14.5px',
  lineHeight: 1.4,
  overflowWrap: 'anywhere',
} as const

const Section = ({
  title,
  children,
}: {
  title: string
  children: ReactNode
}) => (
  <section sx={{ display: 'grid', gridTemplateColumns: '100%', gap: '12px' }}>
    <h2 sx={{ ...headingSx, fontSize: '22px' }}>{title}</h2>
    {children}
  </section>
)

const withMarkdown = (text: string) =>
  inlineParts(text).map((p, i) =>
    p.kind === 'code' ? (
      <code key={i}>{p.text}</code>
    ) : p.kind === 'bold' ? (
      <strong key={i}>{p.text}</strong>
    ) : p.kind === 'link' ? (
      <ExternalLink key={i} href={p.url}>
        {p.text}
      </ExternalLink>
    ) : (
      p.text
    ),
  )

const LinkList = ({ links }: { links: DataLink[] }) => (
  <ul sx={listSx}>
    {links.map((l) => (
      <li key={l.url}>
        <ExternalLink href={l.url}>{l.label}</ExternalLink>
      </li>
    ))}
  </ul>
)

// Returns to the list as it was left; a plain link when the page was opened directly.
const ListLink = () => {
  const router = useRouter()
  return (
    <Link
      href='/'
      onClick={(e) => {
        const newTab = e.metaKey || e.ctrlKey || e.shiftKey
        if (newTab || !openedFromList(window.location.pathname)) return
        e.preventDefault()
        router.back()
      }}
      sx={{ color: 'secondary', ':hover': { color: 'text' } }}
    >
      Datasets
    </Link>
  )
}

export const DatasetPage = ({ feedstock }: { feedstock: FeedstockDetail }) => {
  const { stores, related, citations, examples } = feedstock
  const [storeId, setStoreId] = useState('')
  const [view, setView] = useState<MapView>()
  // Playback updates the view each frame; the snippet may lag a frame rather than hold up the map.
  const shownView = useDeferredValue(view)
  // Time-series stores are opened in the snippet of their web store, not picked on their own.
  const picks = stores.filter((s) => !s.timeseries)
  const store = picks.find((s) => s.id === storeId) ?? picks[0]
  // The same data with a map: dynamical.org's time-series stores have none, their virtual copies do.
  const mapped = mappedCopy(feedstock, related)
  // A dynamical.org virtual copy reads series at a point from its native store, chunked along lead time.
  const timeseries =
    stores.find((s) => s.id === `${store.id}-timeseries`) ??
    nativeCopy(feedstock, related)?.stores[0]
  const hasSeries = (s: { id: string }) =>
    stores.some((t) => t.id === `${s.id}-timeseries`)
  const pickStore = (id: string) => {
    setStoreId(id)
    setView(undefined)
  }
  // Monthly metaflux has no time-series copy; its daily store does.
  const seriesPick = timeseries
    ? undefined
    : picks.find((s) => s.viewer && hasSeries(s))

  return (
    <div sx={{ ...wrapSx, width: '100%' }}>
      <nav
        aria-label='Breadcrumb'
        sx={{ pt: '20px', pb: '12px', fontSize: 1, color: 'secondary' }}
      >
        <ListLink />
        {feedstock.modelName && ` / ${feedstock.modelName}`}
        {` / ${feedstock.title}`}
      </nav>

      <header sx={{ display: 'grid', gap: '12px', pb: '24px' }}>
        <div sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          <Badges entry={{ title: feedstock.title, items: [feedstock] }} />
          {feedstock.tags?.map((tag) => (
            <span key={tag} sx={{ ...badgeSx, borderColor: 'line' }}>
              {facetLabel('kind', tag)}
            </span>
          ))}
        </div>
        <h1
          sx={{
            ...headingSx,
            fontSize: 'clamp(28px, 4vw, 42px)',
            lineHeight: 1.08,
          }}
        >
          {feedstock.title}
        </h1>
        <p sx={{ m: 0, fontSize: 3, lineHeight: 1.4, maxWidth: '68ch' }}>
          {feedstock.summary}
        </p>
      </header>

      <div
        sx={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) 300px',
          alignItems: 'start',
          gap: '56px',
          borderTop: '1px solid',
          borderColor: 'text',
          pt: '28px',
          '@media (max-width: 940px)': {
            gridTemplateColumns: 'minmax(0, 1fr)',
            gap: '38px',
          },
        }}
      >
        <div
          sx={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr)',
            gap: '38px',
          }}
        >
          <Section title='Open this dataset'>
            {picks.length > 1 && (
              <label
                sx={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1fr)',
                  gap: 1,
                }}
              >
                <span sx={labelSx}>Store</span>
                <select
                  value={store.id}
                  onChange={(e) => pickStore(e.target.value)}
                  sx={{ ...controlSx, justifySelf: 'start', maxWidth: '100%' }}
                >
                  {picks.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <CodeBlock code={openSnippet(store, timeseries)} />
            {examples.length > 0 && <LinkList links={examples} />}
          </Section>

          {store.viewer && (
            <Section title='Map'>
              <DataViewer
                key={store.id}
                url={store.url}
                virtual={store.virtual}
                group={store.group}
                bbox={feedstock.bbox}
                mask={feedstock.mask}
                variables={feedstock.cubes[store.id]?.['cube:variables']}
                onView={setView}
                timeseries={timeseries?.url}
                seriesStore={
                  seriesPick && {
                    name: seriesPick.name ?? seriesPick.id,
                    open: () => pickStore(seriesPick.id),
                  }
                }
              />
              {shownView && (
                <div
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(0, 1fr)',
                    gap: 1,
                    mt: 3,
                  }}
                >
                  <span sx={labelSx}>Load what the map shows</span>
                  <CodeBlock code={viewSnippet(shownView)} />
                </div>
              )}
            </Section>
          )}

          {!hasMap(feedstock) && mapped && (
            <Section title='Map'>
              <p sx={{ m: 0, fontSize: 2 }}>
                <Link href={`/feedstock/${mapped.slug}`}>
                  See the map on the virtual copy of this dataset
                </Link>
              </p>
            </Section>
          )}

          <Section title='About'>
            <p
              sx={{
                m: 0,
                fontSize: 2,
                lineHeight: 1.5,
                maxWidth: '68ch',
                whiteSpace: 'pre-line',
                overflowWrap: 'anywhere',
              }}
            >
              {withMarkdown(feedstock.description)}
            </p>
          </Section>

          <Section title='Dimensions and variables'>
            <Variables key={store.id} cube={feedstock.cubes[store.id]} />
          </Section>

          <Section title='License and citation'>
            <p sx={{ m: 0, fontSize: 2 }}>{licenseOf(feedstock)}</p>
            {feedstock.attribution && (
              <p sx={citeSx}>{feedstock.attribution}</p>
            )}
            {citations.length > 0 && (
              <div sx={citeSx}>
                <p sx={{ m: 0, mb: 2 }}>If you use this dataset, cite:</p>
                <LinkList links={citations} />
              </div>
            )}
            {!feedstock.attribution && citations.length === 0 && (
              <p sx={citeSx}>No citation found for this dataset.</p>
            )}
          </Section>

          {related.length > 0 && (
            <Section title={`Other ${feedstock.modelName} datasets`}>
              <ul sx={listSx}>
                {related.map((f) => (
                  <li key={f.slug}>
                    <Link href={`/feedstock/${f.slug}`} sx={{ color: 'text' }}>
                      {memberName(f)}
                    </Link>{' '}
                    <span sx={specSx}>{memberSpec(f)}</span>{' '}
                    {hasMap(f) && <MapBadge />}
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>

        <aside aria-label='Facts'>
          <Facts feedstock={feedstock} />
        </aside>
      </div>
    </div>
  )
}
