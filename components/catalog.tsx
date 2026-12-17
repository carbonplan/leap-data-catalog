/** @jsxImportSource theme-ui */
'use client'

import { FeedstockCard } from '@/components/feedstock-card'
import { FeedstockRow } from '@/components/feedstock-row'
import { FilterRail } from '@/components/filter-rail'
import { SearchBox } from '@/components/search-box'
import {
  buttonSx,
  checkSx,
  gridSx,
  headingSx,
  narrow,
  plainListSx,
  selectInnerSx,
  selectSx,
  wrapSx,
} from '@/components/styles'
import { ToggleTag } from '@/components/toggle-tag'
import { Feedstock } from '@/types/types'
import {
  clearedFilters,
  FACETS,
  facetLabel,
  isNarrowed,
  matches,
  SORTS,
  toEntries,
  toggle,
} from '@/utils/listing'
import type { Entry, Facet, Sort, View } from '@/utils/listing'
import { syncView, useView } from '@/utils/use-view'
import { Button, Select } from '@carbonplan/components'
import { Down, Up, X } from '@carbonplan/icons'
import { useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useState } from 'react'

// Re-reads the url after Next navigates between views of this page (logo, Back).
const UrlWatcher = () => {
  const params = useSearchParams()
  useEffect(syncView, [params])
  return null
}

const plural = (n: number, word: string) =>
  n === 1 ? `1 ${word}` : `${n} ${word}s`

interface ControlsProps {
  view: View
  update: (patch: Partial<View>) => void
}

const Chips = ({ view, update }: ControlsProps) => {
  const chips = FACETS.flatMap(({ key }) =>
    view[key].map((value) => ({ key, value })),
  )
  if (chips.length === 0 && !isNarrowed(view)) return null
  return (
    <div sx={{ display: 'flex', flexWrap: 'wrap', gap: '0 16px' }}>
      {chips.map(({ key, value }) => (
        <Button
          key={`${key} ${value}`}
          type='button'
          aria-label={`Remove filter ${facetLabel(key, value)}`}
          onClick={() => update({ [key]: toggle(view[key], value) })}
          suffix={<X />}
          sx={buttonSx}
        >
          {facetLabel(key, value)}
        </Button>
      ))}
      <Button
        type='button'
        onClick={() => update(clearedFilters)}
        sx={{ ...buttonSx, color: 'secondary' }}
      >
        Clear all
      </Button>
    </div>
  )
}

const Tools = ({ view, update }: ControlsProps) => (
  <>
    <Select
      size='xs'
      aria-label='Sort'
      value={view.sort}
      onChange={(e) => update({ sort: e.target.value as Sort })}
      sx={selectSx}
      sxSelect={selectInnerSx}
    >
      {Object.entries(SORTS).map(([value, label]) => (
        <option key={value} value={value}>
          Sort: {label}
        </option>
      ))}
    </Select>
    <div role='group' aria-label='Layout' sx={{ display: 'flex', gap: 3 }}>
      {(['cards', 'rows'] as const).map((layout) => (
        <ToggleTag
          key={layout}
          pressed={view.layout === layout}
          onClick={() => update({ layout })}
        >
          {layout}
        </ToggleTag>
      ))}
    </div>
  </>
)

interface ResultsProps extends ControlsProps {
  entries: Entry[]
}

const Results = ({ entries, view, update }: ResultsProps) => {
  if (entries.length === 0) {
    const query = view.q.trim()
    return (
      <div sx={{ display: 'grid', gap: 3, justifyItems: 'start', py: 6 }}>
        <p sx={{ m: 0 }}>
          No datasets match {query ? `“${query}”` : 'these filters'}.
        </p>
        <Button
          type='button'
          onClick={() => update(clearedFilters)}
          suffix={<X />}
          sx={buttonSx}
        >
          Clear search and filters
        </Button>
      </div>
    )
  }

  const rows = view.layout === 'rows'
  const Item = rows ? FeedstockRow : FeedstockCard
  return (
    <ul
      sx={
        rows
          ? plainListSx
          : {
              ...gridSx,
              mt: '20px',
              // An open group must not stretch the cards beside it.
              alignItems: view.open.length ? 'start' : 'stretch',
            }
      }
    >
      {entries.map((entry) => (
        <Item
          key={entry.items[0].slug}
          entry={entry}
          open={view.open.includes(entry.title)}
          onToggle={() => update({ open: toggle(view.open, entry.title) })}
        />
      ))}
    </ul>
  )
}

type CatalogProps = {
  feedstocks: Feedstock[]
}

export const Catalog = ({ feedstocks }: CatalogProps) => {
  const [view, update] = useView()
  const [railOpen, setRailOpen] = useState(false)
  const found = feedstocks.filter((f) => matches(f, view))
  const entries = toEntries(found, view)
  const nFilters = FACETS.reduce((n, { key }) => n + view[key].length, 0)

  const toggleFilter = (facet: Facet, value: string) =>
    update({ [facet]: toggle(view[facet], value) })

  return (
    <div sx={wrapSx}>
      <Suspense>
        <UrlWatcher />
      </Suspense>
      <h1
        sx={{
          ...headingSx,
          pt: '36px',
          pb: '20px',
          fontSize: 'clamp(30px, 4vw, 44px)',
          lineHeight: 1.05,
        }}
      >
        LEAP Data Catalog
      </h1>
      <SearchBox search={view.q} setSearch={(q) => update({ q })} />

      <div
        sx={{
          display: 'grid',
          gridTemplateColumns: '210px minmax(0, 1fr)',
          gap: '40px',
          pt: '30px',
          [narrow]: {
            gridTemplateColumns: 'minmax(0, 1fr)',
            gap: '18px',
          },
        }}
      >
        <FilterRail
          id='filters'
          feedstocks={feedstocks}
          view={view}
          open={railOpen}
          onToggle={toggleFilter}
        />
        <div sx={{ minWidth: 0 }}>
          <div
            sx={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: '8px 14px',
              minHeight: 42,
              pb: '10px',
              borderBottom: '1px solid',
              borderColor: 'text',
            }}
          >
            <div
              aria-live='polite'
              sx={{ display: 'flex', alignItems: 'baseline', gap: 2 }}
            >
              <h2 sx={{ ...headingSx, fontSize: 3 }}>
                {plural(found.length, 'dataset')}
              </h2>
              {entries.length < found.length && (
                <span sx={{ fontSize: 1, color: 'secondary' }}>
                  grouped into {entries.length}
                </span>
              )}
            </div>
            <label sx={checkSx}>
              <input
                type='checkbox'
                checked={view.group}
                onChange={() => update({ group: !view.group })}
              />
              Group by model
            </label>
            <Chips view={view} update={update} />
            <div
              sx={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: '4px 20px',
                ml: 'auto',
              }}
            >
              <Tools view={view} update={update} />
              <Button
                type='button'
                aria-expanded={railOpen}
                aria-controls='filters'
                onClick={() => setRailOpen((open) => !open)}
                suffix={railOpen ? <Up /> : <Down />}
                sx={{
                  ...buttonSx,
                  display: 'none',
                  [narrow]: { display: 'block' },
                }}
              >
                {nFilters ? `Filters (${nFilters})` : 'Filters'}
              </Button>
            </div>
          </div>
          <Results entries={entries} view={view} update={update} />
        </div>
      </div>
    </div>
  )
}
