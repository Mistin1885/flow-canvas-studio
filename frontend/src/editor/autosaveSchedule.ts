export const SAVE_IDLE_MS = 2000
export const SAVE_MAX_WAIT_MS = 5000

// The deadline starts with the first dirty edit and is never postponed by
// subsequent edits. A slow request can delay the next batch, not drop it.
export function autosaveSchedule(run: () => void, clock = {
  set: (fn: () => void, ms: number) => window.setTimeout(fn, ms),
  clear: (id: number) => window.clearTimeout(id),
}) {
  let idle: number | undefined, deadline: number | undefined
  function cancel() {
    if (idle !== undefined) clock.clear(idle)
    if (deadline !== undefined) clock.clear(deadline)
    idle = deadline = undefined
  }
  function flush() { cancel(); run() }
  return {
    schedule() {
      if (idle !== undefined) clock.clear(idle)
      idle = clock.set(flush, SAVE_IDLE_MS)
      deadline ??= clock.set(flush, SAVE_MAX_WAIT_MS)
    },
    flush, cancel,
  }
}
