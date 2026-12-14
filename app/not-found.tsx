/** @jsxImportSource theme-ui */
'use client'

import { headingSx, wrapSx } from '@/components/styles'
import Link from 'next/link'

export default function NotFound() {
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
      <h1 sx={{ ...headingSx, fontSize: 5 }}>Page not found</h1>
      <p sx={{ m: 0, fontSize: 2 }}>This page does not exist or has moved.</p>
      <Link href='/' sx={{ fontSize: 2 }}>
        Browse all datasets
      </Link>
    </div>
  )
}
