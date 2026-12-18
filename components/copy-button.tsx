/** @jsxImportSource theme-ui */
import { buttonSx } from '@/components/styles'
import { Button } from '@carbonplan/components'
import { Check } from '@carbonplan/icons'
import { useState } from 'react'
import type { ThemeUIStyleObject } from 'theme-ui'

// Two overlapping squares, drawn like @carbonplan/icons, which has no copy icon.
const keep = { vectorEffect: 'non-scaling-stroke' } as const
// Button sizes its suffix through `sx` and `id`.
const Copy = ({ sx, id }: { sx?: ThemeUIStyleObject; id?: string }) => (
  <svg
    id={id}
    sx={sx}
    viewBox='0 0 24 24'
    width='24'
    height='24'
    fill='none'
    stroke='currentColor'
    strokeWidth='1.5'
    aria-hidden
  >
    <rect x='8' y='8' width='14' height='14' style={keep} />
    <polyline points='16,5 16,2 2,2 2,16 5,16' style={keep} />
  </svg>
)

interface CopyButtonProps {
  text: string
  /** What is copied, for screen readers. */
  label?: string
  /** The button's visible text. */
  action?: string
  className?: string
}

export const CopyButton = ({
  text,
  label,
  action = 'Copy',
  className,
}: CopyButtonProps) => {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1400)
  }
  return (
    <div className={className}>
      <Button
        type='button'
        onClick={copy}
        suffix={copied ? <Check /> : <Copy />}
        sx={buttonSx}
      >
        <span aria-live='polite'>{copied ? 'Copied' : action}</span>
        {label && (
          <span
            sx={{
              position: 'absolute',
              width: 1,
              height: 1,
              overflow: 'hidden',
              clipPath: 'inset(50%)',
            }}
          >
            {' '}
            {label}
          </span>
        )}
      </Button>
    </div>
  )
}
