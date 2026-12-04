import { el } from '../ui/dom.js'
import { inlineTokens } from './links.js'

function pieces(text) {
  return inlineTokens(text).flatMap(token => {
    if (token.type !== 'text') return [token]
    // Unsupported link destinations are literal; never reinterpret their contents.
    if (token.text.startsWith('[') && token.text.endsWith(')')) return [token]
    const result = [], pattern = /\\[\\*_~]|\*\*|__|~~|\*|_/g
    let end = 0
    for (const match of token.text.matchAll(pattern)) {
      if (match.index > end) result.push({ type: 'text', text: token.text.slice(end, match.index) })
      const mark = match[0], before = text[token.start + match.index - 1] || '', after = text[token.start + match.index + mark.length] || ''
      result.push(mark.startsWith('\\') ? { type: 'text', text: mark.slice(1) } : {
        type: 'marker', text: mark,
        open: !!after && !/\s/.test(after) && !(mark.includes('_') && /[\p{L}\p{N}]/u.test(before)),
        close: !!before && !/\s/.test(before) && !(mark.includes('_') && /[\p{L}\p{N}]/u.test(after)),
      })
      end = match.index + mark.length
    }
    if (end < token.text.length) result.push({ type: 'text', text: token.text.slice(end) })
    return result
  })
}

export function renderInline(text, knowledgeLink) {
  const tokens = pieces(text)
  function render(start, end, depth = 0) {
    const result = document.createDocumentFragment()
    for (let i = start; i < end; i++) {
      const token = tokens[i]
      if (token.type === 'marker' && token.open && depth < 32) {
        let close = i + 1
        while (close < end && !(tokens[close].type === 'marker' && tokens[close].text === token.text && tokens[close].close)) close++
        if (close < end) {
          const wrapper = el(token.text === '~~' ? 'del' : token.text.length === 2 ? 'strong' : 'em')
          wrapper.append(render(i + 1, close, depth + 1))
          result.append(wrapper); i = close; continue
        }
      }
      if (token.type === 'literal') result.append(document.createTextNode(token.label))
      else if (token.type === 'code') result.append(el('code', '', token.label))
      else if (token.type === 'knowledge')
        result.append(knowledgeLink ? knowledgeLink(token.key, token.section, token.label) : el('span', 'knowledgeLink', token.label))
      else if (token.type === 'image') {
        const image = el('img')
        image.src = token.src; image.alt = token.label; image.loading = 'lazy'
        result.append(image)
      } else if (token.type === 'link') {
        const a = el('a', 'prose-link', token.label)
        a.href = token.url; a.target = '_blank'; a.rel = 'noopener noreferrer'
        a.title = token.url + '（在新分頁開啟）'
        result.append(a)
      } else result.append(document.createTextNode(token.text))
    }
    return result
  }
  return render(0, tokens.length)
}
