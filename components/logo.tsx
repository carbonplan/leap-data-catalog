/** @jsxImportSource theme-ui */
'use client'

import { useDark } from '@/utils/use-dark'
import Image from 'next/image'

type Props = { width: number; height: number; alt: string }

export const Logo = ({ alt, ...props }: Props) => (
  <Image
    src={useDark() ? '/Leap-Logo-Big-dark.png' : '/Leap-Logo-Big.png'}
    alt={alt}
    sx={{ display: 'block' }}
    {...props}
  />
)
