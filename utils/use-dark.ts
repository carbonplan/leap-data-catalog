import { useSyncExternalStore } from 'react'
import { useColorMode } from 'theme-ui'

const noop = () => () => {}

/** Dark mode, false on the server and first client render so hydration matches. */
export const useDark = () => {
  const [colorMode] = useColorMode()
  const mounted = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  )
  return mounted && colorMode === 'dark'
}
