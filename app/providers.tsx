'use client'

import { theme } from '@/styles/theme'
import { useServerInsertedHTML } from 'next/navigation'
import { useRef } from 'react'
import { InitializeColorMode, ThemeUIProvider } from 'theme-ui'

// Theme UI's own script reads only a stored mode, so a first visit on a dark system would flash light.
const storeSystemMode = `try {
  if (!localStorage.getItem('theme-ui-color-mode') && matchMedia('(prefers-color-scheme: dark)').matches)
    localStorage.setItem('theme-ui-color-mode', 'dark');
} catch (e) {}`

const Providers = ({ children }: { children: React.ReactNode }) => {
  // In the first document only: React warns about scripts it renders in the browser.
  const inserted = useRef(false)
  useServerInsertedHTML(() => {
    if (inserted.current) return null
    inserted.current = true
    return (
      <>
        <script dangerouslySetInnerHTML={{ __html: storeSystemMode }} />
        <InitializeColorMode />
      </>
    )
  })
  return <ThemeUIProvider theme={theme}>{children}</ThemeUIProvider>
}

export default Providers
