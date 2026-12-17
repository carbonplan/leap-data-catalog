/** @jsxImportSource theme-ui */
'use client'

import { FeedstockCard } from '@/components/feedstock-card'
import { FeedstockRow } from '@/components/feedstock-row'
import { FilterRail } from '@/components/filter-rail'
import { SearchBox } from '@/components/search-box'
import {
  buttonSx,
  gridSx,
  headingSx,
  narrow,
  plainListSx,
  selectInnerSx,
  selectSx,
  TITLE_SIZE,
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
  sortFeedstocks,
  toggle,
} from '@/utils/listing'
import type { Facet, Sort, View } from '@/utils/listing'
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
  feedstocks: Feedstock[]
}

const Results = ({ feedstocks, view, update }: ResultsProps) => {
  if (feedstocks.length === 0) {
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
    <ul sx={rows ? plainListSx : { ...gridSx, mt: '20px' }}>
      {feedstocks.map((f) => (
        <Item key={f.slug} feedstock={f} />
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
  const found = sortFeedstocks(
    feedstocks.filter((f) => matches(f, view)),
    view,
  )
  const nFilters = FACETS.reduce((n, { key }) => n + view[key].length, 0)

  const toggleFilter = (facet: Facet, value: string) =>
    update({ [facet]: toggle(view[facet], value) })

  return (
    <div sx={wrapSx}>
      <Suspense>
        <UrlWatcher />
      </Suspense>
      {/* Title and search stay in view while the results scroll. */}
      <div
        sx={{
          position: 'sticky',
          top: 0,
          zIndex: 2,
          bg: 'background',
          pb: '12px',
        }}
      >
        <h1
          sx={{
            ...headingSx,
            pt: '36px',
            pb: '20px',
            fontSize: TITLE_SIZE,
            lineHeight: 1.05,
          }}
        >
          LEAP Data Catalog
        </h1>
        <SearchBox search={view.q} setSearch={(q) => update({ q })} />
      </div>

      <div
        sx={{
          display: 'grid',
          gridTemplateColumns: '210px minmax(0, 1fr)',
          gap: '40px',
          pt: '18px',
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
            <h2 aria-live='polite' sx={{ ...headingSx, fontSize: 3 }}>
              {plural(found.length, 'dataset')}
            </h2>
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
          <Results feedstocks={found} view={view} update={update} />
        </div>
      </div>
    </div>
  )
}
