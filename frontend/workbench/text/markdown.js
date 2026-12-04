// Block parsing is independent of the DOM so all reading surfaces share one grammar.
const fence = line => /^\s{0,3}(`{3,})(.*)$/.exec(line)
const heading = line => /^\s{0,3}(#{1,6})\s+(.+)$/.exec(line)
const item = line => /^(\s*)([-+*]|\d+[.)])\s+(.*)$/.exec(line)
const quote = line => /^\s{0,3}> ?(.*)$/.exec(line)
const rule = line => /^\s{0,3}(?:\*\s*){3,}$|^\s{0,3}(?:-\s*){3,}$|^\s{0,3}(?:_\s*){3,}$/.test(line)

export function tableCells(line, separator = '|') {
  if (separator === '\t') return line.split('\t').map(s => s.trim())
  const cells = []; let cell = '', code = ''
  const text = line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '')
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '\\' && text[i + 1] === '|') { cell += '|'; i++; continue }
    if (c === '`') {
      const run = /^`+/.exec(text.slice(i))[0]
      code = code === run ? '' : code || run
      cell += run; i += run.length - 1
    } else if (c === '|' && !code) { cells.push(cell.trim()); cell = '' }
    else cell += c
  }
  cells.push(cell.trim())
  return cells
}
const divider = line => tableCells(line || '').every(s => /^:?-{3,}:?$/.test(s))
const tableStart = (lines, i) => lines[i].includes('\t') || lines[i].trimStart().startsWith('|') ||
  (lines[i].includes('|') && divider(lines[i + 1]))
const startsBlock = (lines, i) => fence(lines[i]) || heading(lines[i]) || rule(lines[i]) ||
  item(lines[i]) || quote(lines[i]) || tableStart(lines, i)

export function markdownBlocks(text, depth = 0) {
  if (depth > 32) return [{ type: 'paragraph', text }]
  const lines = text.replace(/\r\n?/g, '\n').split('\n'), blocks = []
  if (!text) return blocks
  for (let i = 0; i < lines.length;) {
    const line = lines[i], f = fence(line), h = heading(line), list = item(line)
    if (!line.trim()) { blocks.push({ type: 'blank' }); i++ }
    else if (f) {
      const body = [], marker = f[1][0], length = f[1].length
      i++
      while (i < lines.length && !(new RegExp('^\\s{0,3}' + marker + '{' + length + ',}\\s*$')).test(lines[i])) body.push(lines[i++])
      if (i < lines.length) i++
      blocks.push({ type: 'code', text: body.join('\n'), language: f[2].trim() })
    } else if (h) { blocks.push({ type: 'heading', level: h[1].length, text: h[2].replace(/\s+#+\s*$/, '') }); i++ }
    else if (rule(line)) { blocks.push({ type: 'rule' }); i++ }
    else if (quote(line)) {
      const body = []
      while (i < lines.length && quote(lines[i])) body.push(quote(lines[i++])[1])
      blocks.push({ type: 'quote', children: markdownBlocks(body.join('\n'), depth + 1) })
    } else if (list) {
      const ordered = /^\d/.test(list[2]), indent = list[1].length, entries = []
      const start = ordered ? parseInt(list[2], 10) : undefined
      while (i < lines.length) {
        const next = item(lines[i])
        if (!next || next[1].length !== indent || /^\d/.test(next[2]) !== ordered) break
        const body = [next[3]]; i++
        while (i < lines.length && lines[i].trim() && /^\s+/.test(lines[i]) && lines[i].search(/\S/) > indent) {
          const continuation = lines[i++]
          body.push(continuation.slice(Math.min(indent + next[2].length + 1, continuation.search(/\S/))))
        }
        entries.push(markdownBlocks(body.join('\n'), depth + 1))
      }
      blocks.push({ type: 'list', ordered, start, entries })
    } else if (tableStart(lines, i)) {
      const separator = line.includes('\t') ? '\t' : '|', rows = [tableCells(line, separator)]
      i++
      let align = []
      if (separator === '|' && i < lines.length && divider(lines[i])) {
        align = tableCells(lines[i++]).map(s => s.startsWith(':') ? s.endsWith(':') ? 'center' : 'left' : s.endsWith(':') ? 'right' : '')
      }
      while (i < lines.length && lines[i].trim() && lines[i].includes(separator)) rows.push(tableCells(lines[i++], separator))
      blocks.push({ type: 'table', rows, align })
    } else {
      const body = [line]; i++
      while (i < lines.length && lines[i].trim() && !startsBlock(lines, i)) body.push(lines[i++])
      blocks.push({ type: 'paragraph', text: body.join('\n') })
    }
  }
  return blocks
}
