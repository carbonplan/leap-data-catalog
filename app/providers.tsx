'use client'

import { theme } from '@/styles/theme'
import { InitializeColorMode, ThemeUIProvider } from 'theme-ui'
const Providers = ({ children }: { children: React.ReactNode }) => {
  return (
    <ThemeUIProvider theme={theme}>
      <InitializeColorMode />
      {children}
    </ThemeUIProvider>
  )
}

export default Providers
