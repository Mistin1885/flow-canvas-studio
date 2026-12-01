import { el } from '../ui/dom.js'
import { inlineTokens } from './links.js'

export function renderInline(text, knowledgeLink) {
  const result = document.createDocumentFragment()
  for (const token of inlineTokens(text)) {
    if (token.type === 'literal') result.append(document.createTextNode(token.label))
    else if (token.type === 'code') result.append(el('code', '', token.label))
    else if (token.type === 'knowledge')
      result.append(knowledgeLink ? knowledgeLink(token.key, token.section, token.label) : el('span', 'knowledgeLink', token.label))
    else if (token.type === 'link') {
      const a = el('a', 'prose-link', token.label)
      a.href = token.url
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
      a.title = token.url + '（在新分頁開啟）'
      result.append(a)
    } else result.append(document.createTextNode(token.text))
  }
  return result
}
