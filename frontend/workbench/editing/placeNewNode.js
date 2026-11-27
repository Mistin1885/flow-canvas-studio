import { $ } from '../ui/dom.js'
import { diagramState } from '../diagram/state.js'
import { isFrameNode } from '../graph/nodeTypes.js'
import { sheetInGraph } from '../graph/nodeSheet.js'
import { measureNodeSizes } from '../layout/nodeSize.js'
import { viewportPlacement } from '../layout/nodePlacement.js'
import { gridPlacement } from '../layout/grid.js'
import { storeDisplayedPosition } from './nodePosition.js'

export function placeNewNode(graph, node) {
  const scope = sheetInGraph(graph, node.id)
  const origin = diagramState.layoutInstances.find(i => i.scope === scope)?.scopeOrigin
  const item = { id: node.id, scope, scopeOrigin: origin,
    hasBranch: !node.jumpTo && graph.edges.some(e => e.from === node.id && ['next', 'spine'].includes(e.kind)) }
  measureNodeSizes([item], graph)
  if (isFrameNode(node)) {
    item.w = Math.min(340, Math.max(160, node.title.length * 9 + 28)) * diagramState.readingScale
    item.h = 48 * diagramState.readingScale
  }
  const rect = $('canvas').getBoundingClientRect()
  const desired = viewportPlacement({ width: rect.width, height: rect.height,
    tx: diagramState.tx, ty: diagramState.ty, zoom: diagramState.scale }, item)
  const top = item.badgeTop || 0, bottom = item.badgeBottom || 0
  const boxes = diagramState.layoutInstances
    .filter(i => i.scope === scope && graph.nodes[i.id] && !isFrameNode(graph.nodes[i.id]))
    .map(i => {
      const box = i.inlineFlow || i
      return { x: box.x, y: box.y - (i.badgeTop || 0), w: box.w,
        h: box.h + (i.badgeTop || 0) + (i.badgeBottom || 0) }
    })
  const pos = isFrameNode(node) ? desired : gridPlacement(desired.x, desired.y - top,
    item.w, item.h + top + bottom, boxes, true)
  storeDisplayedPosition(node, item, { x: pos.x, y: pos.y + (isFrameNode(node) ? 0 : top) }, diagramState.readingScale)
}
