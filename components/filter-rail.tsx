/** @jsxImportSource theme-ui */
import {
  buttonSx,
  checkSx,
  labelSx,
  narrow,
  STICKY_TOP,
} from '@/components/styles'
import { Feedstock } from '@/types/types'
import { domainColor, facetCounts, facetLabel } from '@/utils/listing'
import type { Facet, View } from '@/utils/listing'
import { Button } from '@carbonplan/components'
import { Down, Up } from '@carbonplan/icons'
import { useState } from 'react'

// The Model facet shows this many values until expanded.
const SHORT = 5

export const DomainDot = ({ color }: { color: string }) => (
  <span
    aria-hidden
    sx={{
      flex: 'none',
      width: 9,
      height: 9,
      borderRadius: '50%',
      bg: color,
    }}
  />
)

interface FilterRailProps {
  id: string
  feedstocks: Feedstock[]
  view: View
  /** One-column screens only; wider screens always show the rail. */
  open: boolean
  onToggle: (facet: Facet, value: string) => void
}

export const FilterRail = ({
  id,
  feedstocks,
  view,
  open,
  onToggle,
}: FilterRailProps) => {
  const [expanded, setExpanded] = useState(false)
  return (
    <aside
      id={id}
      aria-label='Filters'
      sx={{
        display: 'grid',
        alignContent: 'start',
        gap: 4,
        // Stays beside the results below the sticky search; scrolls itself if taller than the screen.
        position: 'sticky',
        top: `calc(${STICKY_TOP} + 18px)`,
        maxHeight: `calc(100vh - ${STICKY_TOP} - 18px)`,
        overflowY: 'auto',
        // Keeps the counts clear of the scrollbar.
        pr: '10px',
        [narrow]: {
          position: 'static',
          maxHeight: 'none',
          display: open ? 'grid' : 'none',
          gridTemplateColumns: '1fr 1fr',
          p: 3,
          border: '1px solid',
          borderColor: 'line',
        },
      }}
    >
      {facetCounts(feedstocks, view).map(({ key, label, values }) => {
        const long = key === 'model' && values.length > SHORT + 1
        // Selected values stay shown so they can be cleared.
        const shown =
          long && !expanded
            ? values.filter((v, i) => i < SHORT || view[key].includes(v.value))
            : values
        return (
          <fieldset key={key} sx={{ m: 0, p: 0, border: 0, minWidth: 0 }}>
            <legend sx={{ ...labelSx, p: 0, mb: '6px' }}>{label}</legend>
            {shown.map(({ value, count }) => (
              <label
                key={value}
                sx={{
                  ...checkSx,
                  ...(count === 0 &&
                    !view[key].includes(value) && {
                      color: 'secondary',
                      cursor: 'default',
                    }),
                }}
              >
                <input
                  type='checkbox'
                  checked={view[key].includes(value)}
                  // A selected value stays enabled so it can be cleared.
                  disabled={count === 0 && !view[key].includes(value)}
                  onChange={() => onToggle(key, value)}
                />
                {key === 'domain' && <DomainDot color={domainColor([value])} />}
                <span>{facetLabel(key, value)}</span>
                <span
                  sx={{
                    ml: 'auto',
                    color: 'secondary',
                    fontSize: '13px',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {count}
                </span>
              </label>
            ))}
            {long && (
              <Button
                type='button'
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
                suffix={expanded ? <Up /> : <Down />}
                sx={{ ...buttonSx, mt: 1 }}
              >
                {expanded ? 'Show fewer' : `Show all ${values.length}`}
              </Button>
            )}
          </fieldset>
        )
      })}
    </aside>
  )
}
