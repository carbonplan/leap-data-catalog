/** @jsxImportSource theme-ui */
import { Tag } from '@carbonplan/components'
import { ReactNode } from 'react'

interface ToggleTagProps {
  pressed: boolean
  onClick: () => void
  children: ReactNode
}

/** CarbonPlan's Tag as a toggle button; its own role is checkbox, and it dims unselected text too far to read. */
export const ToggleTag = ({ pressed, onClick, children }: ToggleTagProps) => (
  <Tag
    type='button'
    role='button'
    aria-checked={undefined}
    aria-pressed={pressed}
    onClick={onClick}
    sx={{
      fontFamily: 'heading',
      fontWeight: 500,
      letterSpacing: 'smallcaps',
      fontSize: [0, 0, 0, 0],
      py: '6px',
      // Long store names wrap rather than overflow a narrow screen.
      textAlign: 'left',
      color: pressed ? 'primary' : 'secondary',
      borderColor: pressed ? 'primary' : 'transparent',
      opacity: 1,
      ':hover': { color: 'primary' },
    }}
  >
    {children}
  </Tag>
)
