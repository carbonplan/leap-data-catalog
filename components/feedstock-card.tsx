/** @jsxImportSource theme-ui */
import {
  Badges,
  DatasetLink,
  GroupMembers,
  GroupToggle,
  stretchSx,
} from '@/components/entry-parts'
import { headingSx, highlightSx, specSx } from '@/components/styles'
import { entrySpec, entrySummary } from '@/utils/listing'
import type { Entry } from '@/utils/listing'
import { sizedPhoto } from '@/utils/thumbnail'
import { useDark } from '@/utils/use-dark'
import { Image } from 'theme-ui'

const textSx = {
  display: 'flex',
  flexDirection: 'column',
  gap: '7px',
  p: '14px',
} as const

interface FeedstockCardProps {
  entry: Entry
  open?: boolean
  onToggle?: () => void
}

export const FeedstockCard: React.FC<FeedstockCardProps> = ({
  entry,
  open = false,
  onToggle,
}) => {
  const first = entry.items[0]
  const group = entry.items.length > 1 && onToggle
  const dark = useDark()
  const spec = entrySpec(entry)

  return (
    <li
      sx={{
        ...highlightSx,
        minWidth: 0,
        border: '1px solid',
        borderColor: 'line',
      }}
    >
      <div
        sx={{
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <div
          sx={{
            position: 'relative',
            height: 120,
            overflow: 'hidden',
            bg: 'hinted',
            '::after': first.thumbnailIsMap
              ? undefined
              : {
                  content: '""',
                  position: 'absolute',
                  inset: 0,
                  bg: first.color,
                  opacity: 0.42,
                  mixBlendMode: 'multiply',
                },
          }}
        >
          <Image
            src={
              first.thumbnailIsMap
                ? (dark && first.thumbnailDark) || first.thumbnail
                : sizedPhoto(first.thumbnail, 640)
            }
            alt=''
            loading='lazy'
            width={640}
            height={240}
            sx={{
              display: 'block',
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              filter: first.thumbnailIsMap ? undefined : 'grayscale(100%)',
            }}
          />
        </div>
        <div sx={textSx}>
          <h3 sx={{ ...headingSx, fontSize: 3, lineHeight: 1.2 }}>
            {group ? (
              entry.title
            ) : (
              <DatasetLink feedstock={first} sx={stretchSx}>
                {entry.title}
              </DatasetLink>
            )}
          </h3>
          <p sx={{ m: 0, fontSize: 1, lineHeight: 1.4, color: 'secondary' }}>
            {entrySummary(entry)}
          </p>
          {spec && <p sx={specSx}>{spec}</p>}
          <div sx={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            <Badges entry={entry} labelFeatured />
          </div>
          {group && (
            <GroupToggle
              entry={entry}
              open={open}
              onToggle={onToggle}
              sx={stretchSx}
            />
          )}
        </div>
      </div>
      {group && (
        <div sx={{ px: '14px', pb: open ? '14px' : 0 }}>
          <GroupMembers entry={entry} open={open} />
        </div>
      )}
    </li>
  )
}
