import { useEffect, useState } from 'react'

type Features = typeof import('../features')
let request: Promise<Features> | undefined
let prefetched = false

function loadFeatures() {
  // A fast click joins the in-flight download, including the Vite stylesheet.
  request ??= import('../features').catch(error => {
    request = undefined
    throw error
  })
  return request
}

function prefetchWorkbench() {
  if (prefetched) return
  prefetched = true
  // No hidden iframe, live connection or speculative reads of user data.
  for (const asset of document.querySelectorAll<HTMLMetaElement>('meta[name="workbench-asset"]')) {
    const link = document.createElement('link')
    link.rel = 'prefetch'
    link.href = asset.content
    link.fetchPriority = 'low'
    document.head.append(link)
  }
}

function whenIdle(load: () => void) {
  const connection = (navigator as Navigator & {
    connection?: { saveData?: boolean; effectiveType?: string }
  }).connection
  if (connection?.saveData || ['slow-2g', '2g'].includes(connection?.effectiveType ?? '')) return
  if (typeof window.requestIdleCallback === 'function') {
    const task = window.requestIdleCallback(load, { timeout: 1500 })
    return () => window.cancelIdleCallback(task)
  }
  const timer = window.setTimeout(load, 300)
  return () => window.clearTimeout(timer)
}

export function useStudioFeatures({ openingCanvas, openingDialog, canWarm }: {
  openingCanvas: boolean
  openingDialog: boolean
  canWarm: boolean
}) {
  const needed = openingCanvas || openingDialog
  const [features, setFeatures] = useState<Features>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (openingCanvas) prefetchWorkbench()
    if (features) return
    let active = true
    function load() {
      if (!needed) prefetchWorkbench()
      void loadFeatures().then(module => {
        if (active) setFeatures(module)
      }, () => {
        // Background failures stay silent. An explicit action will retry.
        if (active && needed) setFailed(true)
      })
    }
    setFailed(false)
    if (needed) load()
    const cancel = !needed && canWarm ? whenIdle(load) : undefined
    return () => { active = false; cancel?.() }
  }, [needed, canWarm, openingCanvas, features])
  return { features, failed: needed && failed && !features }
}
