/** @jsxImportSource theme-ui */
'use client'

import { CodeBlock } from '@/components/code-block'
import { Collapsible } from '@/components/collapsible'
import { ToggleTag } from '@/components/toggle-tag'
import { Badges, badgeSx } from '@/components/entry-parts'
import {
  headingSx,
  labelSx,
  narrow,
  selectInnerSx,
  selectSx,
  wrapSx,
} from '@/components/styles'
import { Select } from '@carbonplan/components'
import { ExternalLink } from '@/components/external-link'
import { FeedstockDetail, Store } from '@/types/types'
import { inlineParts } from '@/utils/inline'
import { facetLabel } from '@/utils/listing'
import { shapeLine } from '@/utils/cube'
import { SITE } from '@/utils/json-ld'
import { openSnippet, viewSnippet, type MapView } from '@/utils/snippet'
import { openedFromList } from '@/utils/use-view'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ReactNode, useDeferredValue, useEffect, useState } from 'react'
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

/** Each group of an icechunk store and the names of its arrays, read from its snapshot on page open. */
const useGroupArrays = (url: string | undefined) => {
  const [groups, setGroups] = useState<Record<string, string[]>>()
  useEffect(() => {
    if (!url) return
    let stale = false
    import('icechunk-js')
      .then(({ IcechunkStore }) => IcechunkStore.open(url))
      .then((store) => {
        const out: Record<string, string[]> = {}
        for (const node of store.listNodes()) {
          if (node.nodeData?.type !== 'array') continue
          const parts = node.path.split('/').filter(Boolean)
          ;(out[parts.slice(0, -1).join('/')] ??= []).push(parts.at(-1)!)
        }
        if (!stale) setGroups(out)
      })
      // The picker stays hidden and the catalog's model is shown.
      .catch(() => {})
    return () => {
      stale = true
    }
  }, [url])
  return groups
}

export const DatasetPage = ({ feedstock }: { feedstock: FeedstockDetail }) => {
  const { stores } = feedstock
  const [storeId, setStoreId] = useState('')
  const [view, setView] = useState<MapView>()
  const [forSeries, setForSeries] = useState(false)
  // Playback updates the view each frame; the snippet may lag a frame rather than hold up the map.
  const shownView = useDeferredValue(view)
  // Time-series stores are opened in the snippet of their web store, not picked on their own.
  const all = stores.filter((s) => !s.timeseries)
  // A store with model groups (NEX-GDDP-CMIP6) has a model picker; its stores are the scenarios, by group.
  // Until the snapshot is read, the page shows the catalog's model.
  const groups = useGroupArrays(feedstock.modelGroups ? all[0].url : undefined)
  const models = [
    ...new Set(
      Object.keys(groups ?? {})
        .filter((g) => g.includes('/'))
        .map((g) => g.split('/')[0]),
    ),
  ].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
  const [model, setModel] = useState(all[0].group?.split('/')[0] ?? '')
  const inModel = (s: Store): Store =>
    groups && s.group
      ? { ...s, group: `${model}/${s.group.split('/').pop()}` }
      : s
  const picks = all
    .map(inModel)
    .filter((s) => !groups || !!groups[s.group ?? ''])
  const store = picks.find((s) => s.id === storeId) ?? picks[0]
  // The catalog describes one model's variables; another model's group keeps those it has.
  const has = groups?.[store.group ?? '']
  const fullCube = feedstock.cubes[store.id]
  const cube = fullCube && {
    ...fullCube,
    'cube:variables': Object.fromEntries(
      Object.entries(fullCube['cube:variables']).filter(
        ([name]) => !has || has.includes(name),
      ),
    ),
  }
  const timeseries = stores.find((s) => s.id === `${store.id}-timeseries`)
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
        {feedstock.modelName && (
          <>
            {' / '}
            <Link
              href={`/?${new URLSearchParams({ model: feedstock.modelName })}`}
              sx={{ color: 'secondary', ':hover': { color: 'text' } }}
            >
              {feedstock.modelName}
            </Link>
          </>
        )}
        {` / ${feedstock.title}`}
      </nav>

      <header sx={{ display: 'grid', gap: '12px', pb: '24px' }}>
        <div sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          <Badges feedstock={feedstock} />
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
            {models.length > 1 && (
              <div
                sx={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1fr)',
                  gap: 1,
                  mb: 3,
                }}
              >
                <span id='model-label' sx={labelSx}>
                  Model
                </span>
                <Select
                  size='xs'
                  aria-labelledby='model-label'
                  value={model}
                  onChange={(e) => {
                    setModel(e.target.value)
                    setView(undefined)
                  }}
                  sx={{ ...selectSx, maxWidth: 240 }}
                  sxSelect={selectInnerSx}
                >
                  {models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
              </div>
            )}
            {picks.length > 1 && (
              <div
                sx={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1fr)',
                  gap: 1,
                }}
              >
                <span id='store-label' sx={labelSx}>
                  {groups ? 'Scenario' : 'Store'}
                </span>
                {/* Tags, not a select: the catalog has at most 5 stores a dataset, and a select's menu is the OS's. */}
                <div
                  role='group'
                  aria-labelledby='store-label'
                  sx={{ display: 'flex', flexWrap: 'wrap', gap: '4px 12px' }}
                >
                  {picks.map((s) => (
                    <ToggleTag
                      key={s.id}
                      pressed={s.id === store.id}
                      onClick={() => pickStore(s.id)}
                    >
                      {s.name}
                    </ToggleTag>
                  ))}
                </div>
              </div>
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
                key={`${store.id}/${store.group}`}
                url={store.url}
                virtual={store.virtual}
                group={store.group}
                bbox={feedstock.bbox}
                mask={feedstock.mask}
                variables={cube?.['cube:variables']}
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
            closedNote={shapeLine(cube)}
          >
            <Variables key={`${store.id}/${store.group}`} cube={cube} />
          </Collapsible>
        </div>
      </div>
    </div>
  )
}
