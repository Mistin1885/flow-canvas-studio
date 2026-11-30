import { differences, records, type Graph, type Snapshot } from '../api'
import type { Draft } from './draftMerge'

export type EditHints = Pick<Draft, 'createdNode' | 'strict' | 'optionEdits'>
type StoredDraft = Omit<Draft, 'graph'>
export type QueueJournal = { base: Snapshot; flight: StoredDraft | null; tail: StoredDraft }

function hints(a: EditHints, b: EditHints): EditHints {
  return {
    // Multiple creations still use normal dependency-aware conflict review.
    createdNode: a.createdNode && b.createdNode && a.createdNode !== b.createdNode ? undefined : b.createdNode ?? a.createdNode,
    strict: a.strict || b.strict,
    optionEdits: [...(a.optionEdits || []), ...(b.optionEdits || [])],
  }
}

export function makeDraft(base: Snapshot, graph: Graph, extra: EditHints = {}): Draft {
  const ops = differences(base.graph, graph, base.versions), before = records(base.graph)
  return { ...extra, createdNode: ops.filter(op => op.table === 'nodes' && op.version === null && !op.remove).length > 1 ? undefined : extra.createdNode, operation_id: crypto.randomUUID(), graph, base: base.canvas.rev, ops,
    originals: ops.map(op => before[op.table][op.key] ?? null) }
}

function withoutGraph({ graph: _graph, ...value }: Draft): StoredDraft { return value }
function restoreDraft(base: Graph, value: StoredDraft): Draft {
  const data = records(base)
  data.nodes = { ...data.nodes }
  for (const op of value.ops) {
    if (op.remove) delete data[op.table][op.key]
    else data[op.table][op.key] = op.value
  }
  return { ...value, graph: { ...data.meta, nodes: data.nodes, edges: Object.values(data.edges) } as Graph }
}

// The sent batch is immutable until its receipt is known. Later edits belong to
// the tail, including an undo back to the position before the sent batch.
export class SaveQueue {
  base: Snapshot
  graph: Graph
  flight: Draft | null = null
  private pendingHints: EditHints = {}
  private cachedTail: Draft | null = null
  constructor(base: Snapshot) { this.base = base; this.graph = base.graph }
  get snapshot(): Snapshot { return { ...this.base, graph: this.graph } }
  get dirty(): boolean { return !!this.flight || this.tail().ops.length > 0 }
  enqueue(graph: Graph, extra: EditHints = {}) {
    this.graph = graph
    this.pendingHints = hints(this.pendingHints, extra)
    this.cachedTail = null
  }
  private tail(): Draft {
    return this.cachedTail ??= makeDraft(this.flight ? { ...this.base, graph: this.flight.graph } : this.base, this.graph, this.pendingHints)
  }
  take(): Draft | null {
    if (this.flight) return this.flight
    const item = this.tail()
    this.pendingHints = {}
    this.cachedTail = null
    if (!item.ops.length) return null
    this.flight = item
    return item
  }
  acknowledge(revision: number) {
    const sent = this.flight
    if (!sent) throw Error('No save is awaiting confirmation')
    const versions = { nodes: { ...this.base.versions.nodes }, edges: { ...this.base.versions.edges }, meta: { ...this.base.versions.meta } }
    for (const op of sent.ops) {
      if (op.remove) delete versions[op.table][op.key]
      else versions[op.table][op.key] = revision
    }
    // A receipt is not a full team snapshot. Never claim to have received peer
    // revisions that arrived between our base and this transaction.
    const rev = revision === sent.base + 1 ? revision : this.base.canvas.rev
    this.base = { graph: sent.graph, versions, canvas: { ...this.base.canvas, rev } }
    this.flight = null
    this.cachedTail = null
  }
  recovery(): Draft { return makeDraft(this.base, this.graph, hints(this.flight || {}, this.pendingHints)) }
  journal(): QueueJournal {
    return { base: this.base, flight: this.flight && withoutGraph(this.flight), tail: withoutGraph(this.tail()) }
  }
  static restore(value: QueueJournal): SaveQueue {
    const queue = new SaveQueue(value.base)
    queue.flight = value.flight && restoreDraft(value.base.graph, value.flight)
    queue.graph = restoreDraft(queue.flight?.graph ?? value.base.graph, value.tail).graph
    const { createdNode, strict, optionEdits } = value.tail
    queue.pendingHints = { createdNode, strict, optionEdits }
    return queue
  }
}
