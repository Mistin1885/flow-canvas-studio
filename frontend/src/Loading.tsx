import { useState } from 'react'

type Props = {
  children: string
  variant?: 'page' | 'compact' | 'overlay' | 'notice'
  startedAt?: number
}

export function Loading({ children, variant = 'page', startedAt }: Props) {
  // Share one reveal delay across navigation, iframe startup and the first graph.
  // CSS only delays the indicator. Rendering never waits for a timer.
  const [delay] = useState(() => startedAt === undefined
    ? 150 : Math.max(0, 150 - (performance.now() - startedAt)))
  return (
    <div className={'loading loading-' + variant} role="status" aria-atomic="true">
      <span style={{ animationDelay: delay + 'ms' }}>{children}</span>
    </div>
  )
}
