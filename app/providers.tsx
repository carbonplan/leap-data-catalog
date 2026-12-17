'use client'

import { theme } from '@/styles/theme'
import { useServerInsertedHTML } from 'next/navigation'
import { useRef } from 'react'
import { InitializeColorMode, ThemeUIProvider } from 'theme-ui'

const Providers = ({ children }: { children: React.ReactNode }) => {
  // In the first document only: React warns about scripts it renders in the browser.
  const inserted = useRef(false)
  useServerInsertedHTML(() => {
    if (inserted.current) return null
    inserted.current = true
    return <InitializeColorMode />
  })
  return <ThemeUIProvider theme={theme}>{children}</ThemeUIProvider>
}

export default Providers
