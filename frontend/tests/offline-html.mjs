import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect } from '@playwright/test'

export async function verifyOfflineHtml(alice, bob, origin) {
  const directory = await mkdtemp(join(tmpdir(), 'flow-offline-html-'))
  const offline = await alice.context().browser().newContext({ offline: true })
  try {
    const node = id => ({ id, title: id, group: 'QA', decision: false, content: [{ type: 'code', value: 'echo offline' }], layoutPosition: { x: id === 'A' ? 100 : 400, y: 100 }, customField: { retained: true } })
    const graph = { schemaVersion: 1, documentType: 'dfx-project-flow', nodes: { A: node('A'), B: node('B') }, edges: [{ from: 'A', to: 'B', kind: 'next', label: 'next', lineStyle: 'dotted' }] }
    const { workspaces } = await (await alice.request.get(origin + '/api/catalog')).json()
    const created = await alice.request.post(origin + '/api/workspaces/' + workspaces[0].id + '/canvases', { data: { name: 'Offline round trip', graph } })
    assert.equal(created.ok(), true, await created.text())
    const { id } = await created.json(), path = '/api/canvases/' + id
    await alice.goto(origin + '/#canvas/' + id)
    const frame = alice.frameLocator('iframe')
    await expect(frame.locator('#workspace-save-state')).toHaveText('已同步')
    const download = alice.waitForEvent('download')
    await frame.locator('#workspace-save').click()
    const html = join(directory, 'offline.html')
    await (await download).saveAs(html)
    const page = await offline.newPage()
    await page.goto(pathToFileURL(html).href)
    await expect(page.locator('script[src],link[rel="stylesheet"]')).toHaveCount(0)
    const embedded = JSON.parse(await page.locator('#playbook-data').textContent())
    assert.equal(embedded.flowCanvasStudioExport.canvas, id)
    assert.equal(embedded.flowCanvasStudioExport.revision, 1)
    await page.locator('#edit-node').click()
    await page.locator('#node-title').fill('Offline A')
    await page.getByRole('button', { name: '套用變更', exact: true }).click()
    await expect(page.locator('[data-node-id="A"] .node-title')).toHaveText('Offline A')
    const jsonDownload = page.waitForEvent('download')
    await page.locator('#tools-menu summary').click()
    await page.locator('#debug-export').click()
    const jsonPath = join(directory, 'offline.json')
    await (await jsonDownload).saveAs(jsonPath)
    const exported = JSON.parse(await readFile(jsonPath, 'utf8'))
    assert.deepEqual(exported.flowCanvasStudioExport, embedded.flowCanvasStudioExport)
    assert.equal(exported.nodes.A.title, 'Offline A')
    assert.deepEqual(exported.nodes.A.layoutPosition, graph.nodes.A.layoutPosition)
    assert.deepEqual(exported.nodes.A.customField, graph.nodes.A.customField)
    assert.deepEqual(exported.edges, graph.edges)
    const secondDownload = page.waitForEvent('download')
    await page.locator('#workspace-save').click()
    const secondHtml = join(directory, 'second.html')
    await (await secondDownload).saveAs(secondHtml)
    await page.goto(pathToFileURL(secondHtml).href)
    await expect(page.locator('[data-node-id="A"] .node-title')).toHaveText('Offline A')
    assert.deepEqual(JSON.parse(await page.locator('#playbook-data').textContent()).flowCanvasStudioExport, embedded.flowCanvasStudioExport)

    const changed = await bob.request.post(origin + path + '/changes', { data: { base: 1, ops: [{ table: 'nodes', key: 'B', version: 1, value: { ...node('B'), title: 'New team B' } }] } })
    assert.equal(changed.ok(), true, await changed.text())
    await expect(frame.locator('[data-node-id="B"] .node-title')).toHaveText('New team B')
    await frame.locator('#tools-menu summary').click()
    await frame.locator('#debug-import').click()
    const review = alice.getByRole('dialog', { name: '從 JSON 更新畫布' })
    await review.getByLabel('選擇流程 JSON').setInputFiles(jsonPath)
    await expect(review.getByText('以此檔案匯出時的 v1 為基準，已保留之後的獨立修改。')).toBeVisible()
    await review.getByRole('button', { name: '套用 1 項變更', exact: true }).click()
    await expect(review).toHaveCount(0)
    const saved = await (await alice.request.get(origin + path)).json()
    assert.equal(saved.graph.nodes.A.title, 'Offline A')
    assert.equal(saved.graph.nodes.B.title, 'New team B')
    assert.equal(saved.graph.flowCanvasStudioExport, undefined)
    assert.deepEqual(saved.graph.edges, graph.edges)
  } finally {
    await offline.close()
    await rm(directory, { recursive: true, force: true })
  }
}
