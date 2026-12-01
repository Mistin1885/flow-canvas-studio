import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readGraph } from '../workbench/graph/readGraph.js'
import { newMissingTarget } from '../workbench/knowledge/targets.js'
import { inlineTokens, webUrl, linkAt, linkMarkup } from '../workbench/text/links.js'

const links = text => inlineTokens(text).filter(token => token.type === 'link')

test('bare URLs handle Chinese punctuation, balanced paths, IPv6, ports and fragments', () => {
  const text = '參考 https://example.com/a_(b)。以及（http://[::1]:8768/#canvas/A），或 https://example.com/q?a=1&b=2。'
  assert.deepEqual(links(text).map(t => t.url), [
    'https://example.com/a_(b)', 'http://[::1]:8768/#canvas/A', 'https://example.com/q?a=1&b=2',
  ])
  assert.equal(links('(https://example.com/test).')[0].url, 'https://example.com/test')
  assert.equal(inlineTokens(text).map(t => t.text).join(''), text)
})

test('custom names round trip escaped brackets, backslashes and parentheses without touching surrounding prose', () => {
  const label = '手冊 [A] \\ `test`', markup = linkMarkup(label, 'https://example.com/a(b)?q=1#x')
  const text = '之前 ' + markup + ' 之後'
  const [link] = links(text)
  assert.equal(link.label, label)
  assert.equal(link.url, 'https://example.com/a%28b%29?q=1#x')
  assert.equal(text.slice(0, link.start) + '已移除' + text.slice(link.end), '之前 已移除 之後')
})

test('selection finds existing explicit and automatic links, without crossing their boundaries', () => {
  for (const source of ['前 [手冊](https://example.com/a_(b)) 後', '前 https://example.com 後']) {
    const token = links(source)[0]
    assert.deepEqual(linkAt(source, token.start + 1), token)
    assert.deepEqual(linkAt(source, token.start, token.end), token)
    assert.equal(linkAt(source, token.start - 1, token.end), undefined)
    assert.equal(linkAt(source, token.end + 1), undefined)
  }
})

test('code and knowledge references own their spans; unsafe destinations stay literal', () => {
  const source = '`https://example.com/code` [the `guide`](kb:guide#part) [Web `manual`](https://example.com)'
  assert.deepEqual(inlineTokens(source).filter(t => t.type !== 'text').map(t => t.type), ['code', 'knowledge', 'link'])
  for (const url of ['javascript:alert(1)', 'data:text/html,test', '//example.com', 'file:///tmp/test', 'https://', 'https://a b', 'https://user:pass@example.com', 'https://a\\b']) {
    assert.equal(webUrl(url), null, url)
    assert.throws(() => linkMarkup('Link', url), /http/)
    assert.equal(links(`[Link](${url})`).length, 0)
  }
  assert.equal(links('[manual](https://example.com/a_(b))')[0].url, 'https://example.com/a_(b)')
})

test('graph JSON round trips leave command blocks and old fields unchanged', () => {
  const graph = { schemaVersion: 1, documentType: 'dfx-project-flow', nodes: { A: { id: 'A', title: 'Example', group: 'QA', decision: false, description: linkMarkup('文件', 'https://example.com'), content: [
    { type: 'text', value: '自動 https://example.com，' + linkMarkup('手冊', 'http://localhost:8768/#test') },
    { type: 'code', value: 'curl https://example.com', custom: { keep: true } },
  ] } }, edges: [] }
  const restored = readGraph(JSON.parse(JSON.stringify(graph)))
  assert.deepEqual(restored.nodes.A.content, graph.nodes.A.content)
  assert.equal(restored.nodes.A.description, graph.nodes.A.description)
  assert.equal(newMissingTarget(restored), null)
  assert.equal(links(restored.nodes.A.content[0].value).length, 2)
})

test('removing a link retains its visible URL without immediately linking it again', async () => {
  const { unlinkedText } = await import('../workbench/text/links.js')
  const text = unlinkedText('Visit https://example.com/manual now')
  assert.equal(links(text).length, 0)
  assert.equal(inlineTokens(text).map(t => t.label ?? t.text).join(''), 'Visit https://example.com/manual now')
})
