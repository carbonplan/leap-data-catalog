import { narrow } from '@/components/styles'
import { useSyncExternalStore } from 'react'

const query = narrow.replace('@media ', '')

const subscribe = (listener: () => void) => {
  const media = matchMedia(query)
  media.addEventListener('change', listener)
  return () => media.removeEventListener('change', listener)
}

/** Whether the page is one column; false on the server. */
export const useNarrow = () =>
  useSyncExternalStore(
    subscribe,
    () => matchMedia(query).matches,
    () => false,
  )
