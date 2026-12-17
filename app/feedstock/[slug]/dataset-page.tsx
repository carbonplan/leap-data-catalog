/** @jsxImportSource theme-ui */
'use client'

import { CodeBlock } from '@/components/code-block'
import { Collapsible } from '@/components/collapsible'
import { Badges, badgeSx } from '@/components/entry-parts'
import {
  headingSx,
  labelSx,
  narrow,
  selectInnerSx,
  selectSx,
  wrapSx,
} from '@/components/styles'
import { ExternalLink } from '@/components/external-link'
import { FeedstockDetail, Store } from '@/types/types'
import { inlineParts } from '@/utils/inline'
import { facetLabel, hasMap, mappedCopy, nativeCopy } from '@/utils/listing'
import { shapeLine } from '@/utils/cube'
import { SITE } from '@/utils/json-ld'
import { openSnippet, viewSnippet, type MapView } from '@/utils/snippet'
import { openedFromList } from '@/utils/use-view'
import { Select } from '@carbonplan/components'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ReactNode, useDeferredValue, useState } from 'react'
import { DataViewer } from './data-viewer'
import { Facts } from './facts'
import { Variables } from './variables'

interface CodeTabProps {
  pressed: boolean
  onClick: () => void
  children: ReactNode
}

// Joined to the code block below: the open tab has its fill.
const CodeTab = ({ pressed, onClick, children }: CodeTabProps) => (
  <button
    type='button'
    aria-pressed={pressed}
    onClick={onClick}
    sx={{
      ...labelSx,
      px: 3,
      py: '10px',
      border: '1px solid',
      borderColor: pressed ? 'hinted' : 'line',
      borderBottom: 0,
      bg: pressed ? 'hinted' : 'background',
      color: pressed ? 'text' : 'secondary',
      boxShadow: pressed ? 'inset 0 2px 0 var(--theme-ui-colors-text)' : 'none',
      cursor: 'pointer',
      ':hover': { color: 'text' },
    }}
  >
    {children}
  </button>
)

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

const sourceLines = (feedstock: FeedstockDetail, store: Store) => {
  const { title, slug, provenance, attribution, citations } = feedstock
  return [
    `Dataset: ${title}`,
    `Page: ${SITE}/feedstock/${slug}`,
    `Store: ${store.nativeUrl}${store.group ? ` (group ${store.group})` : ''}`,
    `License: ${provenance.license || 'Not stated'}`,
    ...(attribution ? [`Cite: ${attribution}`] : []),
    ...citations.map((c) => `Cite: ${c.url}`),
  ]
}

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
  const { stores, related } = feedstock
  const [storeId, setStoreId] = useState('')
  const [view, setView] = useState<MapView>()
  const [forSeries, setForSeries] = useState(false)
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
          [narrow]: {
            gridTemplateColumns: 'minmax(0, 1fr)',
            gap: '38px',
          },
        }}
      >
        {/* First in the page, so one-column screens show it above the content. */}
        <aside
          aria-label='Dataset info'
          sx={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr)',
            gridColumn: 2,
            gridRow: 1,
            [narrow]: { gridColumn: 1 },
          }}
        >
          <Collapsible title='Dataset info' narrowOnly>
            <Facts feedstock={feedstock} />
          </Collapsible>
        </aside>

        <div
          sx={{
            display: 'grid',
            gridTemplateColumns: 'minmax(0, 1fr)',
            gap: '38px',
            gridColumn: 1,
            gridRow: 1,
            [narrow]: { gridRow: 2 },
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
                <Select
                  size='xs'
                  value={store.id}
                  onChange={(e) => pickStore(e.target.value)}
                  sx={selectSx}
                  sxSelect={selectInnerSx}
                >
                  {picks.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </label>
            )}
            <div>
              {timeseries && (
                <div
                  role='group'
                  aria-label='Store layout'
                  sx={{ display: 'flex' }}
                >
                  <CodeTab
                    pressed={!forSeries}
                    onClick={() => setForSeries(false)}
                  >
                    For maps
                  </CodeTab>
                  <CodeTab
                    pressed={forSeries}
                    onClick={() => setForSeries(true)}
                  >
                    For time series
                  </CodeTab>
                </div>
              )}
              <CodeBlock
                code={
                  timeseries && forSeries
                    ? openSnippet(timeseries, 'ts')
                    : openSnippet(store)
                }
              />
            </div>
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
                about={timeseries && sourceLines(feedstock, timeseries)}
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
                  <span sx={labelSx}>Load this map view in xarray</span>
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

          <Collapsible
            title='Dimensions and variables'
            closedNote={shapeLine(feedstock.cubes[store.id])}
          >
            <Variables key={store.id} cube={feedstock.cubes[store.id]} />
          </Collapsible>
        </div>
      </div>
    </div>
  )
}
