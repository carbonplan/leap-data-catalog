/** @jsxImportSource theme-ui */
import { buttonSx } from '@/components/styles'
import { Button } from '@carbonplan/components'
import { Check, Down } from '@carbonplan/icons'
import { useState } from 'react'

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
        suffix={copied ? <Check /> : <Down />}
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
