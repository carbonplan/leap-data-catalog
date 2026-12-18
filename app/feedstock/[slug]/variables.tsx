/** @jsxImportSource theme-ui */
import { labelSx, phone, plainListSx } from '@/components/styles'
import { Cube } from '@/types/types'
import {
  dimensionNote,
  dimensionRows,
  sharedDimensions,
  variableRows,
} from '@/utils/cube'
import { Fragment, useState } from 'react'
import { ThemeUICSSObject } from 'theme-ui'

const FILTER_ABOVE = 8

const monoSx: ThemeUICSSObject = {
  fontFamily: 'mono',
  fontSize: '13px',
  overflowWrap: 'break-word',
}

// Long names wrap after an underscore, not inside a word.
const Name = ({ children }: { children: string }) =>
  children.split('_').map((part, i) => (
    <Fragment key={i}>
      {i > 0 && (
        <>
          _<wbr />
        </>
      )}
      {part}
    </Fragment>
  ))
const noteSx: ThemeUICSSObject = { m: 0, fontSize: '13px', color: 'secondary' }

// Both tables share these columns, so their lines meet.
const NAME = '38%'
const frameSx: ThemeUICSSObject = { border: '1px solid', borderColor: 'line' }
const cellSx: ThemeUICSSObject = { px: '10px', py: '6px', minWidth: 0 }
const ruledSx: ThemeUICSSObject = {
  ...cellSx,
  borderLeft: '1px solid',
  borderColor: 'line',
}
const headSx: ThemeUICSSObject = {
  ...labelSx,
  fontWeight: 400,
  textAlign: 'left',
  bg: 'hinted',
}

const Dimensions = ({ cube }: { cube: Cube }) => (
  <table
    sx={{
      ...frameSx,
      width: '100%',
      tableLayout: 'fixed',
      borderCollapse: 'collapse',
      fontSize: 1,
      'th, td': { verticalAlign: 'baseline' },
      'tbody tr': { borderTop: '1px solid', borderColor: 'line' },
    }}
  >
    <thead sx={headSx}>
      <tr>
        <th scope='col' sx={{ ...cellSx, ...headSx, width: NAME }}>
          Dimension
        </th>
        <th scope='col' sx={{ ...ruledSx, ...headSx }}>
          Range
        </th>
        <th
          scope='col'
          sx={{ ...ruledSx, ...headSx, width: 176, [phone]: { width: 110 } }}
        >
          Units
        </th>
      </tr>
    </thead>
    <tbody>
      {dimensionRows(cube).map((d) => (
        <tr key={d.name}>
          <th
            scope='row'
            sx={{ ...cellSx, ...monoSx, textAlign: 'left', fontWeight: 400 }}
          >
            <Name>{d.name}</Name>
          </th>
          <td sx={{ ...ruledSx, overflowWrap: 'break-word' }}>
            {[d.from, d.to].filter(Boolean).join(' to ')}
            {/* An open-ended time axis says "to present" instead. */}
            {d.size && d.size !== 'growing' && (
              <span sx={{ color: 'secondary' }}> · {d.size} values</span>
            )}
          </td>
          <td
            sx={{ ...ruledSx, color: 'secondary', overflowWrap: 'break-word' }}
          >
            {d.unit}
          </td>
        </tr>
      ))}
    </tbody>
  </table>
)

const rowSx: ThemeUICSSObject = {
  display: 'grid',
  gridTemplateColumns: `${NAME} minmax(0, 1fr) 140px 36px`,
  fontSize: 1,
  [phone]: { gridTemplateColumns: 'minmax(0, 1fr) auto 30px' },
}
const labelCellSx: ThemeUICSSObject = {
  ...ruledSx,
  [phone]: { gridRow: 2, gridColumn: '1 / -1', borderLeft: 0, pt: 0 },
}
const unitCellSx: ThemeUICSSObject = {
  ...ruledSx,
  overflowWrap: 'break-word',
  [phone]: { borderLeft: 0, maxWidth: 130 },
}

interface VariableProps {
  variable: ReturnType<typeof variableRows>[number]
  shared?: string[]
}

const Variable = ({ variable: v, shared }: VariableProps) => {
  const note = dimensionNote(v.dimensions, shared)
  const row = (
    <>
      <span sx={{ ...cellSx, ...monoSx }}>
        <Name>{v.name}</Name>
      </span>
      <span sx={labelCellSx}>
        {v.label}
        {note && <span sx={{ ...monoSx, color: 'secondary' }}> {note}</span>}
      </span>
      <span sx={{ ...unitCellSx, color: 'secondary' }}>{v.unit}</span>
    </>
  )
  const lineSx = { borderTop: '1px solid', borderColor: 'line' }
  if (!v.comment) return <li sx={{ ...lineSx, ...rowSx }}>{row}</li>
  return (
    <li sx={lineSx}>
      <details
        sx={{
          '& summary::after': {
            content: '"+"',
            py: '6px',
            textAlign: 'center',
            color: 'secondary',
            fontFamily: 'mono',
            [phone]: { gridRow: 1, gridColumn: 3 },
          },
          '&[open] summary::after': { content: '"−"' },
        }}
      >
        <summary
          sx={{
            ...rowSx,
            listStyle: 'none',
            cursor: 'pointer',
            '&::-webkit-details-marker': { display: 'none' },
            ':hover': { bg: 'hinted' },
            // Inside the scroll box, an outer outline would be cut off.
            ':focus-visible': { outlineOffset: '-2px' },
          }}
        >
          {row}
        </summary>
        <div
          sx={{
            ...cellSx,
            py: '10px',
            borderTop: '1px solid',
            borderColor: 'line',
            bg: 'hinted',
          }}
        >
          <p sx={{ ...noteSx, maxWidth: '78ch', color: 'text' }}>{v.comment}</p>
          <p sx={{ ...noteSx, ...monoSx, mt: 1 }}>
            ({v.dimensions.join(', ')})
          </p>
        </div>
      </details>
    </li>
  )
}

export const Variables = ({ cube }: { cube?: Cube }) => {
  const [query, setQuery] = useState('')
  if (!cube)
    return (
      <p sx={{ m: 0, fontSize: 1, color: 'secondary' }}>
        No variable list for this store.
      </p>
    )
  const count = Object.keys(cube['cube:variables']).length
  const rows = variableRows(cube, query)
  const shared = count > 1 ? sharedDimensions(cube) : undefined

  return (
    <>
      <Dimensions cube={cube} />
      <div sx={{ ...frameSx, mt: 2 }}>
        {count > FILTER_ABOVE && (
          <input
            type='search'
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${count} variables`}
            aria-label='Search variables'
            sx={{
              display: 'block',
              width: '100%',
              height: 38,
              px: '10px',
              fontFamily: 'body',
              fontSize: 1,
              color: 'text',
              bg: 'background',
              border: 0,
              borderBottom: '1px solid',
              borderColor: 'line',
              borderRadius: 0,
              '::placeholder': { color: 'secondary', opacity: 1 },
              ':focus-visible': { outlineOffset: '-2px' },
            }}
          />
        )}
        {/* Focusable, so the list can be scrolled with the keyboard. */}
        <div
          tabIndex={0}
          role='region'
          aria-label='Variables'
          sx={{ maxHeight: 440, overflowY: 'auto' }}
        >
          <div
            aria-hidden
            sx={{
              ...rowSx,
              ...headSx,
              fontSize: 0,
              position: 'sticky',
              top: 0,
              zIndex: 1,
            }}
          >
            <span sx={cellSx}>Variable</span>
            <span sx={{ ...ruledSx, [phone]: { display: 'none' } }}>
              Description
            </span>
            <span sx={unitCellSx}>Units</span>
          </div>
          <ul sx={plainListSx}>
            {rows.map((v) => (
              <Variable key={v.name} variable={v} shared={shared} />
            ))}
            {rows.length === 0 && (
              <li sx={{ ...cellSx, fontSize: 1 }}>No variables match.</li>
            )}
          </ul>
        </div>
      </div>
    </>
  )
}
