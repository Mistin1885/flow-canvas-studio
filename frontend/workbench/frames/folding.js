import { isFrameNode } from '../graph/nodeTypes.js'
import { sheetInGraph } from '../graph/nodeSheet.js'

export const foldedFrames = new Set()
export function hiddenFrameMembers(graph, folded = foldedFrames, visibleNodes) {
  const hidden = new Set()
  const pending = [...folded]
  // A member can be a separate branch root. Its frame must still be visible.
  // Keep this derived state separate from the user's own frame toggles.
  if (visibleNodes) for (const node of Object.values(graph.nodes)) {
    if (isFrameNode(node) && node.frameMembers?.length && !visibleNodes.has(node.id)) pending.push(node.id)
  }
  const visited = new Set()
  for (const id of pending) {
    if (visited.has(id)) continue
    visited.add(id)
    const node = graph.nodes[id]
    if (!node) continue
    if (isFrameNode(node)) {
      for (const member of node.frameMembers || []) {
        if (member === id || !graph.nodes[member]) continue
        hidden.add(member)
        pending.push(member)
      }
    }
    if (hidden.has(id)) for (const flow of graph.subflows || []) {
      if (flow.parent !== id) continue
      for (const member of Object.values(graph.nodes)) if (sheetInGraph(graph, member.id) === flow.id) {
        hidden.add(member.id)
        pending.push(member.id)
      }
    }
  }
  return hidden
}
