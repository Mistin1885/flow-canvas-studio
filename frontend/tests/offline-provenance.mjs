import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'esbuild'

const bundle = await build({ stdin: { contents: `export * from './src/import/provenance'; export * from './src/import/merge'; export {validate} from './src/import/file';`, resolveDir: new URL('../', import.meta.url).pathname }, bundle: true, write: false, platform: 'node', format: 'esm' })
const { exportOfflineDocument, unpackDocument, identifyChanges, compare, resolve, validate } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'))
const base = () => ({ canvas: { id: 'offline-qa', rev: 1 }, graph: { schemaVersion: 1, documentType: 'dfx-project-flow', nodes: Object.fromEntries(['A','B'].map(id => [id, { id, title: id, group: 'QA', decision: false, content: [], layoutPosition: { x: id === 'A' ? 80 : 380, y: 100 }, custom: { keep: true } }])), edges: [{from:'A',to:'B',kind:'next',label:'next',lineStyle:'dotted'}] }, versions: { nodes: { A: 1, B: 1 }, edges: { '["A","B","next","next"]': 1 }, meta: { schemaVersion: 1, documentType: 1 } } })
async function plan(document, team) {
  const { graph, manifest } = unpackDocument(document)
  validate(graph)
  const origin = await identifyChanges(graph, manifest, team)
  const groups = compare(team.graph, graph, team, origin)
  return { groups, result: resolve(team, groups, {}) }
}

test('HTML provenance preserves independent team updates after offline edits', async () => {
  const original = base(), document = await exportOfflineDocument(original, structuredClone(original.graph))
  document.nodes.A.title = 'Offline A'
  const team = base(); team.canvas.rev = 2; team.versions.nodes.B = 2; team.graph.nodes.B.title = 'Team B'
  const { result } = await plan(document, team)
  assert.equal(result.unresolved, 0)
  assert.equal(result.graph.nodes.A.title, 'Offline A')
  assert.equal(result.graph.nodes.B.title, 'Team B')
  assert.deepEqual(result.graph.edges, original.graph.edges)
  assert.deepEqual(result.graph.nodes.A.custom, {keep:true})
})
test('downloading during autosave retains unsent edits as offline changes', async () => {
  const original = base(), optimistic = structuredClone(original.graph)
  optimistic.nodes.A.layoutPosition.x = 240
  const document = await exportOfflineDocument(original, optimistic)
  const { result } = await plan(document, original)
  assert.equal(result.ops.length, 1)
  assert.equal(result.graph.nodes.A.layoutPosition.x, 240)
  assert.equal(original.graph.nodes.A.layoutPosition.x, 80)
})
test('JSON and repeated HTML serialization keep the original baseline, including deletions', async () => {
  const original = base(), document = await exportOfflineDocument(original, structuredClone(original.graph))
  const manifest = structuredClone(document.flowCanvasStudioExport)
  delete document.nodes.B; document.edges = []
  const reopened = JSON.parse(JSON.stringify(JSON.parse(JSON.stringify(document))))
  assert.deepEqual(reopened.flowCanvasStudioExport, manifest)
  const { result } = await plan(reopened, original)
  assert.equal(result.unresolved, 0)
  assert.equal(result.graph.nodes.B, undefined)
  assert.deepEqual(result.graph.edges, [])
})
test('the same node changed by a peer requires explicit conflict resolution', async () => {
  const original = base(), document = await exportOfflineDocument(original, structuredClone(original.graph))
  document.nodes.A.title = 'Offline A'
  const team = base(); team.canvas.rev = 2; team.versions.nodes.A = 2; team.graph.nodes.A.title = 'Team A'
  const { result, groups } = await plan(document, team)
  assert.equal(result.unresolved, 1)
  assert.equal(result.graph.nodes.A.title, 'Team A')
  const selected = resolve(team, groups, { [groups.find(g => g.conflict).token]: 'file' })
  assert.equal(selected.graph.nodes.A.title, 'Offline A')
  assert.equal(selected.ops[0].version, 2)
})
test('a different destination canvas does not reuse the source revision', async () => {
  const original = base(), document = await exportOfflineDocument(original, original.graph)
  const other = base(); other.canvas.id = 'another-canvas'
  const { graph, manifest } = unpackDocument(document)
  assert.equal(await identifyChanges(graph, manifest, other), undefined)
})
