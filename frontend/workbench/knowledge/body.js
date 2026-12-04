import { markdownBlocks } from '../text/markdown.js'
import { renderInline } from '../text/render.js'
import { el } from '../ui/dom.js'
import '../text/markdown.css'

export function hasTable(text) {
  const contains = blocks => blocks.some(b => b.type === 'table' ||
    (b.children && contains(b.children)) || (b.entries && b.entries.some(contains)))
  return contains(markdownBlocks(text))
}

// Node details, editor previews and both knowledge readers use this renderer.
// Only DOM nodes are created; authored HTML remains literal text.
export function renderBody(text, knowledgeLink) {
  const root = el('div', 'knowledgeBody markdown-body')
  const inline = (tag, text) => {
    const node = el(tag)
    node.append(renderInline(text, knowledgeLink))
    return node
  }
  function append(parent, blocks) {
    for (const block of blocks) {
      if (block.type === 'blank') {
        const blank = el('div', 'markdown-blank')
        blank.setAttribute('aria-hidden', 'true'); blank.append(el('br')); parent.append(blank)
      } else if (block.type === 'paragraph') parent.append(inline('p', block.text))
      else if (block.type === 'heading') parent.append(inline('h' + Math.min(6, block.level + 2), block.text))
      else if (block.type === 'rule') parent.append(el('hr'))
      else if (block.type === 'code') {
        const pre = el('pre'), code = el('code', '', block.text)
        pre.append(code); parent.append(pre)
      } else if (block.type === 'quote') {
        const quote = el('blockquote'); append(quote, block.children); parent.append(quote)
      } else if (block.type === 'list') {
        const list = el(block.ordered ? 'ol' : 'ul')
        if (block.ordered) list.start = block.start
        for (const content of block.entries) { const li = el('li'); append(li, content); list.append(li) }
        parent.append(list)
      } else if (block.type === 'table') {
        const wrap = el('div', 'markdown-table'), table = el('table'), head = el('thead'), body = el('tbody')
        block.rows.forEach((cells, index) => {
          const tr = el('tr')
          for (const [column, cell] of cells.entries()) {
            const td = inline(index ? 'td' : 'th', cell)
            if (!index) td.scope = 'col'
            if (block.align[column]) td.style.textAlign = block.align[column]
            tr.append(td)
          }
          ;(index ? body : head).append(tr)
        })
        table.append(head, body); wrap.append(table); parent.append(wrap)
      }
    }
  }
  append(root, markdownBlocks(text))
  return root
}
