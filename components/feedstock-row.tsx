/** @jsxImportSource theme-ui */
import {
  Badges,
  DatasetLink,
  GroupMembers,
  GroupToggle,
  stretchSx,
} from '@/components/entry-parts'
import { DomainDot } from '@/components/filter-rail'
import { headingSx, highlightSx, phone, specSx } from '@/components/styles'
import { entrySpec, entrySummary } from '@/utils/listing'
import type { Entry } from '@/utils/listing'

interface FeedstockRowProps {
  entry: Entry
  open: boolean
  onToggle: () => void
}

export const FeedstockRow: React.FC<FeedstockRowProps> = ({
  entry,
  open,
  onToggle,
}) => {
  const first = entry.items[0]
  const group = entry.items.length > 1
  const spec = entrySpec(entry)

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
          {group ? (
            entry.title
          ) : (
            <DatasetLink feedstock={first} sx={stretchSx}>
              {entry.title}
            </DatasetLink>
          )}
        </h3>
        <p sx={{ m: 0, fontSize: '15px', lineHeight: 1.4, maxWidth: '78ch' }}>
          {entrySummary(entry)}
        </p>
        {spec && <p sx={specSx}>{spec}</p>}
        {group && (
          <GroupToggle
            entry={entry}
            open={open}
            onToggle={onToggle}
            sx={stretchSx}
          />
        )}
        {group && <GroupMembers entry={entry} open={open} sideBySide />}
      </div>
      <div
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'flex-start',
          gap: '6px',
        }}
      >
        <Badges entry={entry} labelFeatured />
      </div>
    </li>
  )
}
