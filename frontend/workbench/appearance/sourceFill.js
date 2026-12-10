import { graphModel } from '../graph/model.js'
import { diagramState } from '../diagram/state.js'
import { defaultColors, effectiveStyle } from './schema.js'
import { resolvedEdgeColors } from './edgeColors.js'
import { readableInk } from './contrast.js'

let colorContext

// Resolve the base fill, excluding hover effects and in-flight transitions. Canvas normalizes
// rgb(), color-mix() and other computed colors to the hex used by the pickers.
export function sourceFillColor(from) {
  const graph = graphModel.document
  const id = from?.startsWith('flow:')
    ? graph.subflows?.find(flow => flow.id === from.slice(5))?.parent : from
  const node = graph.nodes[id]
  const mode = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
  const explicit = node && effectiveStyle(graph, node)[mode]
  if (explicit) return explicit
  const card = diagramState.domNodes.get(id) || [...diagramState.domNodes.values()].find(card => card.dataset.nodeId === id)
  if (!card) return defaultColors[mode]
  const style = getComputedStyle(card)
  const color = style.getPropertyValue('--node-bg').trim() || style.backgroundColor
  colorContext ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  colorContext.clearRect(0, 0, 1, 1)
  colorContext.fillStyle = defaultColors[mode]
  colorContext.fillStyle = color
  colorContext.fillRect(0, 0, 1, 1)
  const pixel = colorContext.getImageData(0, 0, 1, 1).data
  return pixel[3] ? '#' + [...pixel].slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('') : defaultColors[mode]
}

export function refreshConnectionColors() {
  const fills = new Map()
  function paint(group, edge) {
    if (!fills.has(edge.from)) fills.set(edge.from, sourceFillColor(edge.from))
    const colors = resolvedEdgeColors(edge, fills.get(edge.from))
    group.classList.add('user-color')
    group.style.setProperty('--edge-color', colors.line)
    const background = group.querySelector('.edge-annotation rect')
    const label = group.querySelector('.edge-annotation text')
    if (background) {
      background.style.setProperty('fill', colors.background, 'important')
      background.style.stroke = readableInk(colors.background)
    }
    if (label) label.style.setProperty('fill', readableInk(colors.background), 'important')
  }
  for (const view of diagramState.edgeViews) if (view.link?.edge) paint(view.group, view.link.edge)
  for (const group of document.querySelectorAll('#paths .graph-link')) if (group._edge) paint(group, group._edge)
}
