import { useEffect, useRef, useState, type RefObject } from 'react'
import { api, ApiError, differences, records, errorText, type Canvas, type Graph, type Snapshot } from '../api'
import type { Workbench } from './WorkbenchWindow'
import { nodePresence } from './nodePresence'
import type { SharedOptionEdit } from './sharedOptionReview'
import type { Draft } from './draftMerge'
import { SaveQueue, type QueueJournal } from './saveQueue'
import { autosaveSchedule } from './autosaveSchedule'

export function useCanvasSession(
  canvas: Canvas,
  identity: string,
  frame: RefObject<HTMLIFrameElement | null>,
  loaded: boolean,
  open: (id: string) => void,
) {
  const [status, setStatus] = useState('連線中')
  const [issue, setIssue] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [canvasName, setCanvasName] = useState(canvas.name)
  const [remoteRev, setRemoteRev] = useState(0)
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const current = useRef<Snapshot | null>(null)
  const [pending, setPending] = useState(false)
  const actions = useRef({ submitReview: (_item: Draft) => {}, retry: () => {}, discard: () => {}, refreshTo: (_rev: number) => {}, exportBase: (): Snapshot | null => null })
  const cacheKey = 'flow-draft:' + identity + ':' + canvas.id
  useEffect(() => {
    if (!loaded) return
    const win = frame.current?.contentWindow as Workbench
    const editor = win.T1Playbook
    if (!editor) {
      setIssue('工作台載入失敗，請重新整理')
      return
    }
    let active = true, fetching = false, writing = false, connected = false,
      wanted = 0, missingAt = -1, failures = 0, flushDue = false
    let queue: SaveQueue | null = null, blocked: Draft | null = null,
      deferred: Draft | null = null, exclusive: Draft | null = null
    let failure = '', storageIssue = '', unreadable = false
    let socket: WebSocket | undefined, timer: number | undefined,
      retryTimer: number | undefined, saveRetry: number | undefined
    const schedule = autosaveSchedule(() => { void flush() })
    const presence = nodePresence(win, node => {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ editing: node }))
    })
    current.current = null
    setReady(false)
    editor.configureDrafts({ user: identity, canvas: canvas.id, snapshot: () => current.current })

    function persist() {
      if (unreadable) return
      try {
        if (queue?.dirty || blocked || deferred || exclusive) {
          // One baseline plus changed records, rather than three complete graphs.
          sessionStorage.setItem(cacheKey, JSON.stringify({ schema: 2, queue: queue?.journal(), blocked, deferred, exclusive }))
        } else sessionStorage.removeItem(cacheKey)
        storageIssue = ''
      } catch {
        storageIssue = '瀏覽器無法暫存最新變更，請保持此分頁開啟並下載草稿。'
      }
    }
    function statusText() {
      if (!active) return
      const dirty = !!queue?.dirty
      setPending(dirty || !!blocked || !!deferred || !!exclusive)
      setBusy(!!exclusive || (writing && !queue))
      setDraft(blocked || (failure && queue ? { ...queue.recovery(), awaitingConfirmation: true } : null))
      setIssue(storageIssue || failure)
      setStatus(missingAt >= 0 ? '畫布已刪除' : blocked ? '草稿待處理' : failure && dirty ? '等待重試儲存' :
        writing ? '背景儲存中' : dirty ? '變更待同步' : connected ? '即時同步' : '重新連線中')
      // Network latency never locks ordinary editing. Review/detached form
      // transactions remain exclusive until their confirmed snapshot is loaded.
      win.document.body.inert = !current.current || !!blocked || !!deferred || !!exclusive || missingAt >= 0
    }
    function updateLocalSnapshot() {
      if (queue) current.current = queue.snapshot
    }
    async function refresh() {
      if (!active || unreadable || fetching || writing || queue?.dirty || blocked || deferred || exclusive ||
          (current.current && editor.editing(true))) return
      if (missingAt >= wanted || (current.current && current.current.canvas.rev >= wanted)) return
      fetching = true
      try {
        const snap = await api<Snapshot>('canvases/' + canvas.id)
        if (!active || writing || queue?.dirty || blocked || deferred || exclusive ||
            (current.current && editor.editing(true))) return
        if (current.current && snap.canvas.rev <= current.current.canvas.rev) return
        missingAt = -1
        editor.receive(snap.graph)
        queue = new SaveQueue(snap)
        current.current = snap
        editor.refreshTeamForm()
        setReady(true)
        setCanvasName(snap.canvas.name)
        failure = ''
        persist()
        statusText()
      } catch (err) {
        if (active) {
          failure = errorText(err)
          if (err instanceof ApiError && err.status === 404) {
            missingAt = wanted
            setReady(false)
            failure = '這張畫布已刪除，管理員可在備份管理中還原。'
          } else {
            clearTimeout(retryTimer)
            retryTimer = window.setTimeout(refresh, 3500)
          }
          statusText()
        }
      } finally {
        fetching = false
        if (active && current.current && missingAt < wanted && current.current.canvas.rev < wanted &&
            !editor.editing(true) && !queue?.dirty && !blocked && !deferred && !exclusive && !writing)
          retryTimer = window.setTimeout(refresh, 500)
      }
    }
    function post(item: Draft) {
      return api<{ rev: number }>('canvases/' + canvas.id + '/changes', 'POST', {
        operation_id: item.operation_id, strict: item.strict, base: item.base, ops: item.ops,
      }, AbortSignal.timeout(15000))
    }
    function retryLater() {
      clearTimeout(saveRetry)
      saveRetry = window.setTimeout(() => { saveRetry = undefined; void flush() },
        Math.min(30000, 1000 * 2 ** Math.min(failures++, 5)))
    }
    async function flush() {
      if (!active || blocked || exclusive || !queue) return
      if (writing) { flushDue = true; return }
      flushDue = false
      schedule.cancel()
      clearTimeout(saveRetry)
      saveRetry = undefined
      const item = queue.take()
      if (!item) {
        persist()
        statusText()
        if (deferred) { const next = deferred; deferred = null; void saveExclusive(next) }
        else void refresh()
        return
      }
      writing = true
      persist() // Persist the immutable operation ID before sending anything.
      statusText()
      try {
        const result = await post(item)
        if (!active) return
        queue.acknowledge(result.rev)
        updateLocalSnapshot()
        wanted = Math.max(wanted, result.rev)
        failure = ''
        failures = 0
        if (!queue.dirty && !deferred) editor.saved()
      } catch (err) {
        if (!active) return
        failure = errorText(err)
        if (err instanceof ApiError && err.status >= 400 && err.status < 500 &&
            ![408, 429].includes(err.status)) {
          // Include every edit made after the request started in conflict review.
          blocked = { ...queue.recovery(), confirmedConflict: err.status === 409 }
        } else retryLater() // A lost response may have committed: replay the same ID.
      } finally {
        writing = false
        if (active) {
          persist()
          statusText()
          if (!blocked && saveRetry === undefined) {
            if (deferred || (queue?.dirty && flushDue)) void flush()
            else if (queue?.dirty) schedule.schedule()
            else void refresh()
          }
        }
      }
    }
    async function saveExclusive(item: Draft) {
      if (writing || exclusive) return
      schedule.cancel()
      clearTimeout(saveRetry)
      saveRetry = undefined
      writing = true
      exclusive = item
      queue = null
      blocked = null
      failure = ''
      persist()
      statusText()
      try {
        const result = await post(item)
        if (!active) return
        wanted = Math.max(wanted, result.rev)
        queue = null
        current.current = null
        setReady(false)
        failure = ''
      } catch (err) {
        if (!active) return
        const known = err instanceof ApiError && err.status >= 400 && err.status < 500 && ![408, 429].includes(err.status)
        blocked = { ...item, confirmedConflict: err instanceof ApiError && err.status === 409,
          awaitingConfirmation: !known }
        failure = errorText(err)
      } finally {
        writing = false
        exclusive = null
        if (active) {
          persist()
          statusText()
          if (!blocked) {
            if (deferred) { const next = deferred; deferred = null; void saveExclusive(next) }
            else void refresh()
          }
        }
      }
    }
    async function clearCanvas() {
      const snap = current.current
      if (!snap || writing || queue?.dirty || blocked || deferred || exclusive || editor.editing() || missingAt >= 0) return
      if (!window.confirm('清空「' + snap.canvas.name + '」的所有節點、連線與畫布設定？畫布名稱會保留，管理員可在 7 天內還原。')) return
      writing = true
      setBusy(true)
      win.document.body.inert = true
      try {
        const result = await api<{ rev: number }>('canvases/' + canvas.id + '/clear', 'POST', { base: snap.canvas.rev })
        wanted = Math.max(wanted, result.rev)
      } catch (err) {
        if (active) failure = errorText(err)
      } finally {
        writing = false
        if (active) { statusText(); void refresh() }
      }
    }
    function change(event: Event) {
      if (!current.current || !queue || blocked || exclusive || deferred) return
      const { previous, next, createdNode, optionEdits, formBase } = (event as CustomEvent<{ previous: Graph; next: Graph; formBase?: Snapshot; optionEdits?: SharedOptionEdit[]; createdNode?: string }>).detail
      const extra = { createdNode, ...(optionEdits?.length ? { strict: true, optionEdits } : {}) }
      if (formBase) {
        // A private form based on an older team revision must retain that exact
        // baseline. Drain local edits first, then use the existing review path.
        const ops = differences(previous, next, formBase.versions), originals = records(previous)
        if (!ops.length) return
        deferred = { ...extra, operation_id: crypto.randomUUID(), graph: next, ops,
          originals: ops.map(op => originals[op.table][op.key] ?? null), base: formBase.canvas.rev }
      } else {
        queue.enqueue(next, extra)
        updateLocalSnapshot()
      }
      persist()
      statusText()
      if (deferred) { if (saveRetry === undefined) void flush() }
      else if (!queue.dirty) { schedule.cancel(); editor.saved() }
      else if (saveRetry === undefined) schedule.schedule()
    }
    function connect() {
      if (!active) return
      const url = new URL('/api/canvases/' + canvas.id + '/live', location.href)
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      socket = new WebSocket(url)
      socket.onopen = () => presence.connected()
      socket.onmessage = (event) => {
        if (!active) return
        const msg = JSON.parse(event.data)
        if (Array.isArray(msg.editors)) presence.receive(msg.editing, msg.editors)
        if (msg.rev) {
          setRemoteRev((rev) => Math.max(rev, msg.rev))
          wanted = Math.max(wanted, msg.rev)
          void refresh()
        }
        connected = true
        statusText()
      }
      socket.onclose = () => {
        if (!active) return
        connected = false
        presence.clear()
        statusText()
        timer = window.setTimeout(connect, 1800)
      }
    }
    try {
      const raw = sessionStorage.getItem(cacheKey)
      if (raw) {
        const saved = JSON.parse(raw) as { schema?: number; queue?: QueueJournal; blocked?: Draft; deferred?: Draft; exclusive?: Draft } & Draft
        if (saved.schema === 2) {
          queue = saved.queue ? SaveQueue.restore(saved.queue) : null
          blocked = saved.blocked || saved.exclusive || null
          deferred = saved.deferred || null
          if (saved.exclusive) blocked = { ...saved.exclusive, awaitingConfirmation: true }
          if (queue) {
            editor.receive(queue.graph)
            updateLocalSnapshot()
            setReady(true)
          }
          failure = blocked ? '已找回尚未完成的儲存，請重試或比對草稿。' : ''
        } else {
          saved.operation_id ??= crypto.randomUUID()
          blocked = saved
          failure = '已找回此分頁上次尚未確認儲存的草稿'
        }
      }
    } catch {
      unreadable = true
      failure = '無法讀取本機草稿，請保留此分頁，暫勿清除瀏覽器資料。'
    }
    actions.current = {
      exportBase: () => queue?.base ?? null,
      submitReview: item => {
        if (writing || exclusive || blocked?.awaitingConfirmation) return
        // The reviewed graph includes the full queue tail, not just its first request.
        queue = null
        void saveExclusive(item)
      },
      refreshTo: rev => { wanted = Math.max(wanted, rev); void refresh() },
      retry: () => {
        if (writing || exclusive) return
        if (blocked && (!queue || blocked.awaitingConfirmation)) {
          const item = blocked
          queue = null
          void saveExclusive(item)
        } else {
          blocked = null
          failure = ''
          void flush()
        }
      },
      discard: () => {
        if (writing || exclusive || blocked?.awaitingConfirmation || (failure && queue?.flight && !blocked)) return
        schedule.cancel()
        clearTimeout(saveRetry)
        queue = null
        blocked = deferred = null
        failure = ''
        current.current = null
        setReady(false)
        persist()
        statusText()
        void refresh()
      },
    }
    function unload(e: BeforeUnloadEvent) {
      if (queue?.dirty || blocked || deferred || exclusive || editor.editing()) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    function resume() {
      if (active) void refresh()
    }
    function checkpoint() { persist(); if (!blocked) schedule.flush() }
    function visibility() { if (document.visibilityState === 'hidden') checkpoint() }
    statusText()
    win.addEventListener('studio-clear', clearCanvas)
    win.addEventListener('studio-change', change)
    win.document.addEventListener('close', resume, true)
    win.document.addEventListener('pointerup', resume)
    window.addEventListener('beforeunload', unload)
    window.addEventListener('pagehide', checkpoint)
    document.addEventListener('visibilitychange', visibility)
    connect()
    if (queue?.dirty || deferred) void flush()
    else void refresh()
    return () => {
      persist()
      active = false
      schedule.cancel()
      clearTimeout(saveRetry)
      clearTimeout(timer)
      clearTimeout(retryTimer)
      presence.close()
      socket?.close()
      win.removeEventListener('studio-clear', clearCanvas)
      win.removeEventListener('studio-change', change)
      win.document.removeEventListener('close', resume, true)
      win.document.removeEventListener('pointerup', resume)
      window.removeEventListener('beforeunload', unload)
      window.removeEventListener('pagehide', checkpoint)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [loaded, canvas.id, cacheKey])

  async function fork() {
    if (!draft) return
    setBusy(true)
    try {
      const { id } = await api<{ id: string }>('workspaces/' + canvas.workspace + '/canvases', 'POST', {
        name: canvasName.slice(0, 110) + ' · 草稿',
        graph: draft.graph,
      })
      actions.current.discard()
      open(id)
    } catch (err) {
      setIssue(errorText(err))
    } finally {
      setBusy(false)
    }
  }
  function download() {
    const graph = draft?.graph ?? current.current?.graph
    if (!graph) return
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(graph, null, 2)], { type: 'application/json' }),
    )
    const link = document.createElement('a')
    link.href = url
    link.download = canvasName + '-draft.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  return { canvasName, remoteRev, status, issue, draft, pending, busy, ready, current, actions, fork, download }
}
