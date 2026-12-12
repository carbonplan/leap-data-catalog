/** @jsxImportSource theme-ui */
'use client'

import { controlSx, headingSx, wrapSx } from '@/components/styles'
import { useEffect } from 'react'

export default function Error({
  error,
  retry,
}: {
  error: unknown
  retry: () => void
}) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <div
      sx={{
        ...wrapSx,
        display: 'grid',
        justifyItems: 'start',
        gap: 3,
        py: 8,
      }}
    >
      <h1 sx={{ ...headingSx, fontSize: 5 }}>This page could not be loaded</h1>
      <p sx={{ m: 0, fontSize: 2 }}>
        The catalog may be briefly unavailable. Try again in a moment.
      </p>
      <button type='button' onClick={() => retry()} sx={controlSx}>
        Try again
      </button>
    </div>
  )
}
