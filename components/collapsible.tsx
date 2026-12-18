/** @jsxImportSource theme-ui */
import { headingSx, narrow, specSx } from '@/components/styles'
import { useNarrow } from '@/utils/use-narrow'
import { ReactNode, useId, useState } from 'react'

interface CollapsibleProps {
  title: string
  /** Wide screens show the content with no heading. */
  narrowOnly?: boolean
  /** Shown in place of the content while closed. */
  closedNote?: string
  children: ReactNode
}

/** A section that starts open on wide screens and closed on narrow ones. */
export const Collapsible = ({
  title,
  narrowOnly,
  closedNote,
  children,
}: CollapsibleProps) => {
  const id = useId()
  const isNarrow = useNarrow()
  const [choice, setChoice] = useState<boolean>()
  const open = choice ?? !isNarrow
  const chosen = choice ? 'grid' : 'none'

  return (
    <section sx={{ display: 'grid', gridTemplateColumns: '100%', gap: '12px' }}>
      <h2
        sx={{
          ...headingSx,
          fontSize: '22px',
          ...(narrowOnly && {
            display: 'none',
            [narrow]: { display: 'block' },
          }),
        }}
      >
        <button
          type='button'
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setChoice(!open)}
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 3,
            width: '100%',
            p: 0,
            pb: 2,
            border: 0,
            borderBottom: '1px solid',
            borderColor: 'line',
            bg: 'transparent',
            color: 'text',
            font: 'inherit',
            letterSpacing: 'inherit',
            textAlign: 'left',
            cursor: 'pointer',
            svg: { stroke: 'secondary' },
            ':hover svg': { stroke: 'text' },
          }}
        >
          {title}
          {/* CarbonPlan's Expander icon; the component is a checkbox, which cannot sit in a button. */}
          <svg viewBox='0 0 16 16' width={16} height={16} aria-hidden>
            <path
              d='M8,0 V16 M0,8 H16'
              sx={{
                strokeWidth: 2,
                transition: 'transform 0.25s',
                transformOrigin: '8px 8px',
                transform: open ? 'rotate(45deg)' : 'none',
              }}
            />
          </svg>
        </button>
      </h2>
      {closedNote && (
        <p
          sx={{
            ...specSx,
            display: choice === false ? 'block' : 'none',
            [narrow]: { display: choice ? 'none' : 'block' },
          }}
        >
          {closedNote}
        </p>
      )}
      <div
        id={id}
        // Until a click, CSS decides, so nothing flashes before the script runs.
        sx={{
          gridTemplateColumns: 'minmax(0, 1fr)',
          gap: '12px',
          display: choice === undefined || narrowOnly ? 'grid' : chosen,
          [narrow]: { display: choice === undefined ? 'none' : chosen },
        }}
      >
        {children}
      </div>
    </section>
  )
}
