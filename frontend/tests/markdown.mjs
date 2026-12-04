import assert from 'node:assert/strict'
import { test } from 'node:test'
import { markdownBlocks, tableCells } from '../workbench/text/markdown.js'
import { inlineTokens } from '../workbench/text/links.js'

test('authored line breaks and empty lines survive CRLF and lone CR input', () => {
  assert.deepEqual(markdownBlocks('第一行\r\n第二行\r\n\r\n\r\n最後\r下一行'), [
    { type: 'paragraph', text: '第一行\n第二行' }, { type: 'blank' }, { type: 'blank' },
    { type: 'paragraph', text: '最後\n下一行' },
  ])
})
test('headings, numbered lists, nested lists and quotes keep their structure', () => {
  const blocks = markdownBlocks('# 標題\n3. 第一項\n   - 子項\n4. 第二項\n> 引用\n> 下一行\n---')
  assert.equal(blocks[0].level, 1)
  assert.equal(blocks[1].start, 3)
  assert.equal(blocks[1].entries.length, 2)
  assert.equal(blocks[1].entries[0][1].type, 'list')
  assert.equal(blocks[1].entries[0][1].entries[0][0].text, '子項')
  assert.equal(blocks[2].children[0].text, '引用\n下一行')
  assert.equal(blocks[3].type, 'rule')
})
test('pipe and pasted TSV tables preserve cells and alignment', () => {
  assert.deepEqual(tableCells('| `a|b` | a\\|b |'), ['`a|b`', 'a|b'])
  const [table] = markdownBlocks('項目 | 結果\n:--- | ---:\n**A** | 通過')
  assert.equal(table.type, 'table')
  assert.deepEqual(table.align, ['left', 'right'])
  assert.deepEqual(table.rows, [['項目', '結果'], ['**A**', '通過']])
  assert.deepEqual(markdownBlocks('A\tB\n1\t2')[0].rows, [['A', 'B'], ['1', '2']])
})
test('fenced examples remain literal including links, pipes and shorter fences', () => {
  const [code] = markdownBlocks('````bash\ncurl https://example.com\n```\n| A | B |\n**literal**\n````')
  assert.equal(code.type, 'code')
  assert.equal(code.text, 'curl https://example.com\n```\n| A | B |\n**literal**')
  assert.equal(markdownBlocks('# C#')[0].text, 'C#')
})
test('knowledge images remain portable while unsafe image sources stay literal', () => {
  assert.equal(inlineTokens('![logo](data:image/png;base64,AAAA)')[0].type, 'image')
  assert.equal(inlineTokens('![logo](https://example.com/logo_(1).png)')[0].type, 'image')
  for (const url of ['javascript:alert(1)', 'data:image/svg+xml;base64,AAAA', 'file:///etc/passwd'])
    assert.equal(inlineTokens(`![logo](${url})`)[0].type, 'text')
  assert.equal(inlineTokens('`![literal](https://example.com)`')[0].type, 'code')
})
