const wait = (ms: number) =>
  new Promise<false>((resolve) => setTimeout(resolve, ms, false))

/**
 * Loads, then shows, one target at a time. Targets that arrive meanwhile replace each other, so only the newest
 * runs next. A target still loading after `patience` ms is skipped once a newer one waits: a stalled request
 * must not hold up the rest. `load` and `show` must handle their own errors.
 */
export const latestOnly = <T>(
  load: (target: T) => Promise<unknown>,
  show: (target: T) => Promise<void>,
  patience = 1000,
) => {
  let next: { target: T } | undefined
  let busy = false
  return async (target: T): Promise<void> => {
    next = { target }
    if (busy) return
    busy = true
    try {
      while (next) {
        const { target: current }: { target: T } = next
        next = undefined
        const loading = load(current).then(() => true)
        let loaded = false
        do loaded = await Promise.race([loading, wait(patience)])
        while (!loaded && !next)
        if (loaded) await show(current)
      }
    } finally {
      busy = false
    }
  }
}

/** The next `count` indices in the direction of travel, wrapping at the ends; none after a jump longer than `count`. */
export const framesAhead = (
  from: number,
  to: number,
  size: number,
  count: number,
): number[] => {
  const step = Math.sign(to - from)
  if (step === 0 || Math.abs(to - from) > count) return []
  return Array.from(
    { length: Math.min(count, size - 1) },
    (_, k) => (to + step * (k + 1) + size * count) % size,
  )
}
