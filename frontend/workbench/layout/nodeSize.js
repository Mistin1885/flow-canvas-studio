import { renderFoldControls } from '../diagram/foldControls.js'
import { renderBadges } from '../badges/canvas.js'
import { effectiveStyle } from '../appearance/schema.js'
import { diagramState } from '../diagram/state.js'
import { graphModel } from '../graph/model.js'
import { $, el } from '../ui/dom.js'
import { effectiveType } from '../graph/nodeTypes.js'
import { tagList } from '../diagram/visibleGraph.js'
import { paintCard } from '../appearance/styles.js'

// Presentation preferences do not modify the flow graph or commands.
export function measureNodeSizes(instances, graph = graphModel.document) {
  const s = diagramState.readingScale,
    flows = graph.subflows || []
  const probe = el('div')
  probe.style.cssText =
    'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;width:0;height:0;overflow:hidden'
  const samples = instances.map((i) => {
    const n = graph.nodes[i.id],
      kind = i.isExit ? 'return' : effectiveType(n),
      step = i.scope !== 'project',
      card = el('div', 'node'),
      body = el('button', 'node-body')
    card.style.cssText =
      'position:relative;width:max-content;height:auto;min-width:' +
      Math.ceil((step ? 112 : 154) * s) +
      'px;max-width:' +
      Math.ceil((step ? 228 : 280) * s) +
      'px'
    body.append(
      el('span', 'node-kicker', (kind === 'decision' ? '◇ 決策 · ' : '') + tagList(n).join(' · ')),
      el('span', 'node-title', (kind === 'return' ? '↩ ' : n.jumpTo ? '↗ ' : '') + n.title),
    )
    paintCard(card, effectiveStyle(graph, n))
    card.append(body)
    renderFoldControls(card, i, flows.find(flow => flow.parent === i.id), n.title, n)
    if (n.badges) renderBadges(card, n, false, graph)
    probe.append(card)
    return card
  })
  $('nodes').append(probe)
  instances.forEach((i, k) => {
    const card = samples[k]
    const railHeight = side => {
      const rail = card.querySelector('.badge-rail-' + side)
      return rail ? rail.offsetHeight + 3 : 0
    }
    i.badgeTop = railHeight('top')
    i.badgeBottom = railHeight('bottom')
    const custom = graph.nodes[i.id].layoutSize
    i.w = custom ? custom.width * s : card.offsetWidth
    i.h = custom ? custom.height * s : Math.max(Math.ceil((i.scope === 'project' ? 64 : 54) * s), card.offsetHeight + 2)
  })
  probe.remove()
}

function sizeReadableNodes() {
  diagramState.W = Math.round(280 * diagramState.readingScale)
  diagramState.H = Math.round(66 * diagramState.readingScale)
  measureNodeSizes(diagramState.instances)
  document.documentElement.style.setProperty('--node-w', diagramState.W + 'px')
  document.documentElement.style.setProperty('--node-h', diagramState.H + 'px')
}

export { sizeReadableNodes }
