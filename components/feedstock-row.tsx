/** @jsxImportSource theme-ui */
import { Badges, DatasetLink, stretchSx } from '@/components/entry-parts'
import { DomainDot } from '@/components/filter-rail'
import { headingSx, highlightSx, phone, specSx } from '@/components/styles'
import { Feedstock } from '@/types/types'
import { cardSpec } from '@/utils/listing'

export const FeedstockRow = ({
  feedstock: first,
}: {
  feedstock: Feedstock
}) => {
  const spec = cardSpec(first)

  return (
    <li
      sx={{
        ...highlightSx,
        position: 'relative',
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr) auto',
        gap: '4px 20px',
        mx: '-12px',
        px: '12px',
        py: '15px',
        borderBottom: '1px solid',
        borderColor: 'line',
        [phone]: {
          gridTemplateColumns: 'minmax(0, 1fr)',
        },
      }}
    >
      <div sx={{ display: 'grid', gap: '4px', minWidth: 0 }}>
        <h3
          sx={{
            ...headingSx,
            display: 'flex',
            alignItems: 'baseline',
            gap: '9px',
            fontSize: 3,
            lineHeight: 1.25,
          }}
        >
          <DomainDot color={first.color} />
          <DatasetLink feedstock={first} sx={stretchSx}>
            {first.title}
          </DatasetLink>
        </h3>
        <p sx={{ m: 0, fontSize: '15px', lineHeight: 1.4, maxWidth: '78ch' }}>
          {first.summary}
        </p>
        {spec && <p sx={specSx}>{spec}</p>}
      </div>
      <div
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'flex-start',
          gap: '6px',
        }}
      >
        <Badges feedstock={first} labelFeatured />
      </div>
    </li>
  )
}
