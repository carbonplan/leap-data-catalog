/** @jsxImportSource theme-ui */
import { Feedstock } from '@/types/types'
import { hasMap, SOURCES } from '@/utils/listing'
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
  feedstock: Feedstock
  /** In the list only; a dataset's own page leaves it out. */
  labelFeatured?: boolean
}

export const Badges = ({ feedstock: f, labelFeatured }: BadgesProps) => {
  const { origin, provenance } = f
  // Other sources are named by who hosts the data, so every card says where it comes from.
  const source =
    origin === 'external'
      ? provenance.providers.find((p) => p.roles?.includes('host'))?.name
      : (SOURCES[origin] ?? origin)
  return (
    <>
      {labelFeatured && f.featured !== undefined && (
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
      {hasMap(f) && <MapBadge />}
      {f.stores.some((s) => s.pyramid) && (
        <span
          title='Multiscale pyramid: lower-resolution copies for fast maps'
          sx={{ ...badgeSx, borderColor: 'line' }}
        >
          Pyramid
        </span>
      )}
      {f.stores.some((s) => s.virtual) && (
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
