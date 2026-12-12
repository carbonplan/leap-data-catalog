/** @jsxImportSource theme-ui */
'use client'

import Image from 'next/image'
import { useSyncExternalStore } from 'react'
import { useColorMode } from 'theme-ui'

const noop = () => () => {}

type Props = { width: number; height: number; alt: string }

// Light src on the server and first client render, so hydration matches.
export const Logo = ({ alt, ...props }: Props) => {
  const [colorMode] = useColorMode()
  const mounted = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  )
  const dark = mounted && colorMode === 'dark'
  return (
    <Image
      src={dark ? '/Leap-Logo-Big-dark.png' : '/Leap-Logo-Big.png'}
      alt={alt}
      sx={{ display: 'block' }}
      {...props}
    />
  )
}
