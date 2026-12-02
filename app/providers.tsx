'use client'

import { theme } from '@/styles/theme'
import { ThemeUIProvider } from 'theme-ui'
const Providers = ({ children }: { children: React.ReactNode }) => {
  return <ThemeUIProvider theme={theme}>{children}</ThemeUIProvider>
}

export default Providers
