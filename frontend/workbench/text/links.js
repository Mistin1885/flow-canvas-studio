// Small inline grammar shared by the inspector, previews and link editor.
// Content stays plain text in JSON; HTML is never interpreted.
export function webUrl(value) {
  const text = value.trim()
  if (!/^https?:\/\//i.test(text) || /[\s<>"`\\]/.test(text)) return null
  try {
    const url = new URL(text)
    return url.hostname && !url.username && !url.password ? text : null
  } catch { return null }
}

function markdownAt(text, start) {
  let label = '', i = start + 1
  for (; i < text.length && text[i] !== '\n'; i++) {
    if (text[i] === '\\' && /[\\[\]]/.test(text[i + 1] || '')) label += text[++i]
    else if (text[i] === ']') break
    else label += text[i]
  }
  if (text[i] !== ']' || text[i + 1] !== '(') return null
  const from = i + 2
  let depth = 1
  for (i = from; i < text.length && text[i] !== '\n'; i++) {
    if (text[i] === '(') depth++
    if (text[i] === ')' && --depth === 0) {
      const destination = text.slice(from, i)
      const kb = /^kb:([\w-]+)(?:#([\w-]+))?$/.exec(destination)
      return { end: i + 1, label, destination, kb }
    }
  }
  return null
}

function bareUrl(text) {
  let value = /^https?:\/\/[^\s<>"`，。；：！？、（）「」『』【】]+/i.exec(text)?.[0] || ''
  let previous
  do {
    previous = value
    value = value.replace(/[.,;:!'”’]+$/, '')
    for (const [open, close] of [['(', ')'], ['[', ']'], ['{', '}']]) {
      const count = c => value.split(c).length - 1
      while (value.endsWith(close) && count(close) > count(open)) value = value.slice(0, -1)
    }
  } while (previous !== value)
  return webUrl(value)
}

export function inlineTokens(text) {
  const tokens = [], starts = /`+|!?\[|\\?https?:\/\//gi
  let cursor = 0, match
  const push = (start, end, token) => {
    if (start > cursor) tokens.push({ type: 'text', text: text.slice(cursor, start), start: cursor, end: start })
    tokens.push({ ...token, text: text.slice(start, end), start, end })
    cursor = end
    starts.lastIndex = end
  }
  while ((match = starts.exec(text))) {
    const start = match.index
    if (match[0][0] === '`') {
      const close = text.indexOf(match[0], starts.lastIndex)
      if (close >= 0) push(start, close + match[0].length, { type: 'code', label: text.slice(starts.lastIndex, close) })
    } else if (match[0].endsWith('[')) {
      const image = match[0][0] === '!'
      const link = markdownAt(text, start + (image ? 1 : 0))
      if (!link) continue
      const url = webUrl(link.destination)
      if (image) {
        const src = url || (/^data:image\/(?:png|jpeg|webp);base64,[\w+/=]+$/.test(link.destination) ? link.destination : null)
        push(start, link.end, src ? { type: 'image', label: link.label, src } : { type: 'text' })
        continue
      }
      push(start, link.end, link.kb
        ? { type: 'knowledge', label: link.label, key: link.kb[1], section: link.kb[2] }
        : url && link.label.trim() ? { type: 'link', label: link.label, url, explicit: true } : { type: 'text' })
    } else {
      const escaped = match[0][0] === '\\'
      const url = bareUrl(text.slice(start + (escaped ? 1 : 0)))
      if (url) push(start, start + url.length + (escaped ? 1 : 0), escaped
        ? { type: 'literal', label: url }
        : { type: 'link', label: url, url, explicit: false })
    }
  }
  if (cursor < text.length) tokens.push({ type: 'text', text: text.slice(cursor), start: cursor, end: text.length })
  return tokens
}

export function linkAt(text, start, end = start) {
  return inlineTokens(text).find(token => token.type === 'link' && start >= token.start &&
    end <= token.end && (start < token.end || start === end))
}

export function linkMarkup(label, url) {
  const destination = webUrl(url)
  if (!destination) throw new Error('請輸入完整的 http:// 或 https:// 網址。')
  const title = (label.trim() || destination).replace(/[\r\n]+/g, ' ').replace(/[\\[\]]/g, '\\$&')
  return `[${title}](${destination.replaceAll('(', '%28').replaceAll(')', '%29')})`
}

export function unlinkedText(label) {
  // Preserve visible URLs when the user explicitly removes their hyperlink.
  return label.replace(/https?:\/\//gi, '\\$&')
}
