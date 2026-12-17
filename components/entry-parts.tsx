/** @jsxImportSource theme-ui */
import { phone, plainListSx, specSx } from '@/components/styles'
import { Feedstock } from '@/types/types'
import { hasMap, memberName, memberSpec, SOURCES } from '@/utils/listing'
import type { Entry } from '@/utils/listing'
import { markOpened } from '@/utils/use-view'
import Link from 'next/link'
import { ReactNode } from 'react'
import { ThemeUICSSObject } from 'theme-ui'

// Makes the whole positioned parent clickable without wrapping it in a link.
export const stretchSx: ThemeUICSSObject = {
  '::after': { content: '""', position: 'absolute', inset: 0 },
}

interface DatasetLinkProps {
  feedstock: Feedstock
  children: ReactNode
  className?: string
}

export const DatasetLink = ({
  feedstock,
  children,
  className,
}: DatasetLinkProps) => {
  const href = `/feedstock/${feedstock.slug}`
  return (
    <Link
      href={href}
      onClick={() => markOpened(href)}
      className={className}
      sx={{
        color: 'text',
        textDecoration: 'none',
        ':hover': {
          textDecoration: 'underline',
          textUnderlineOffset: '3px',
        },
      }}
    >
      {children}
    </Link>
  )
}

export const badgeSx: ThemeUICSSObject = {
  px: '7px',
  py: '5px',
  fontFamily: 'heading',
  fontWeight: 500,
  fontSize: '11.5px',
  lineHeight: 1,
  letterSpacing: '.04em',
  whiteSpace: 'nowrap',
  border: '1px solid',
}

export const MapBadge = () => (
  <span sx={{ ...badgeSx, borderColor: 'line', bg: 'hinted' }}>Map</span>
)

interface BadgesProps {
  entry: Entry
  /** In the list only; a dataset's own page leaves it out. */
  labelFeatured?: boolean
}

export const Badges = ({ entry, labelFeatured }: BadgesProps) => {
  const { origin, provenance } = entry.items[0]
  // Other sources are named by who hosts the data, so every card says where it comes from.
  const source =
    origin === 'external'
      ? provenance.providers.find((p) => p.roles?.includes('host'))?.name
      : (SOURCES[origin] ?? origin)
  return (
    <>
      {labelFeatured && entry.items.some((f) => f.featured !== undefined) && (
        <span
          sx={{
            ...badgeSx,
            bg: 'text',
            borderColor: 'text',
            color: 'background',
          }}
        >
          Featured
        </span>
      )}
      {source && (
        <span
          sx={{ ...badgeSx, borderColor: origin === 'leap' ? 'text' : 'line' }}
        >
          {source}
        </span>
      )}
      {entry.items.some(hasMap) && <MapBadge />}
      {entry.items.some((f) => f.stores.some((s) => s.pyramid)) && (
        <span
          title='Multiscale pyramid: lower-resolution copies for fast maps'
          sx={{ ...badgeSx, borderColor: 'line' }}
        >
          Pyramid
        </span>
      )}
      {entry.items.every((f) => f.stores.some((s) => s.virtual)) && (
        <span
          title='Virtual: opens like any Zarr or Icechunk store, but reads chunks from the original NetCDF or GRIB files'
          sx={{ ...badgeSx, borderColor: 'line' }}
        >
          Virtual
        </span>
      )}
    </>
  )
}

interface GroupToggleProps {
  entry: Entry
  open: boolean
  onToggle: () => void
  className?: string
}

export const GroupToggle = ({
  entry,
  open,
  onToggle,
  className,
}: GroupToggleProps) => (
  <button
    type='button'
    aria-expanded={open}
    aria-controls={`group-${entry.items[0].slug}`}
    aria-label={`${open ? 'Hide' : 'Show'} ${entry.items.length} datasets: ${entry.title}`}
    onClick={onToggle}
    className={className}
    sx={{
      p: 0,
      border: 0,
      bg: 'transparent',
      color: 'text',
      fontFamily: 'body',
      fontSize: 1,
      lineHeight: 1.4,
      textAlign: 'left',
      width: 'fit-content',
      textDecoration: 'underline',
      textUnderlineOffset: '3px',
      cursor: 'pointer',
    }}
  >
    <span aria-hidden sx={{ display: 'inline-block', mr: 1 }}>
      {open ? '▾' : '▸'}
    </span>
    {open ? 'Hide' : 'Show'} {entry.items.length} datasets
  </button>
)

export const GroupMembers = ({
  entry,
  open,
  sideBySide,
}: {
  entry: Entry
  open: boolean
  sideBySide?: boolean
}) => (
  <ul
    id={`group-${entry.items[0].slug}`}
    hidden={!open}
    // Above the stretched link of the card or row, so each dataset can be clicked.
    sx={{ ...plainListSx, position: 'relative', zIndex: 1, mt: 2 }}
  >
    {entry.items.map((f) => (
      <li
        key={f.slug}
        sx={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr)',
          gap: '2px 18px',
          py: '6px',
          borderTop: '1px solid',
          borderColor: 'line',
          fontSize: '14.5px',
          ...(sideBySide && {
            gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.1fr)',
            [phone]: { gridTemplateColumns: 'minmax(0, 1fr)' },
          }),
        }}
      >
        <DatasetLink feedstock={f}>{memberName(f)}</DatasetLink>
        <span sx={specSx}>{memberSpec(f)}</span>
      </li>
    ))}
  </ul>
)
