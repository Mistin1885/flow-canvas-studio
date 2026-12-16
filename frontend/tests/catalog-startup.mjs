import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { build } from 'esbuild'

const root = new URL('../', import.meta.url)
const html = await readFile(new URL('index.html', root), 'utf8')
const inline = html.match(/<script>([\s\S]*?)<\/script>/)[1]
const bundle = await build({
  absWorkingDir: root.pathname, entryPoints: ['src/api.ts'],
  bundle: true, write: false, format: 'iife', globalName: 'client',
})

function load(pathname = '/', hash = '', first) {
  const calls = []
  const context = {
    window: {}, location: { pathname, hash },
    fetch: async path => {
      calls.push(path)
      if (calls.length === 1 && first) return first()
      return Response.json({ request: calls.length })
    },
  }
  runInNewContext(inline, context)
  runInNewContext(bundle.outputFiles[0].text, context)
  return { calls, api: context.client.api }
}

test('home directory starts before login, is consumed once and never reused on refresh', async () => {
  const { calls, api } = load()
  assert.deepEqual(calls, ['/api/catalog/page'])
  await api('session/login', 'POST')
  assert.equal((await api('catalog/page')).request, 1)
  assert.equal((await api('catalog/page')).request, 3)
})

test('skip early reads on direct links and admin, discard stale reads after navigation', async () => {
  for (const [path, hash] of [['/', '#canvas/c'], ['/', '#workspace/w'], ['/admin', '']])
    assert.deepEqual(load(path, hash).calls, [])
  const { api } = load()
  assert.equal((await api('catalog/page?canvas=c')).request, 2)
  assert.equal((await api('catalog/page')).request, 3)
})

test('retry a transport failure but surface a server error without a second request', async () => {
  const offline = load('/', '', () => { throw Error('network') })
  assert.equal((await offline.api('catalog/page')).request, 2)
  const denied = load('/', '', () => Response.json({detail: 'denied'}, {status: 403}))
  await assert.rejects(denied.api('catalog/page'), { message: 'denied', status: 403 })
  assert.equal(denied.calls.length, 1)
})
