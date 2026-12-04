import { renderBody } from '../knowledge/body.js'
import { $, el, svg } from '../ui/dom.js'
import { linkAt, linkMarkup, unlinkedText, webUrl } from '../text/links.js'
import { renderInline } from '../text/render.js'

function linkIcon() {
  const image = svg('svg', { viewBox: '0 0 24 24', class: 'icon', 'aria-hidden': 'true' })
  image.append(svg('path', { d: 'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7', 'stroke-linecap': 'round' }))
  return image
}

function openLinkEditor(field) {
  const original = field.value, start = field.selectionStart, end = field.selectionEnd
  const existing = linkAt(original, start, end)
  const selected = original.slice(start, end)
  const dialog = el('dialog', 'prose-link-dialog')
  dialog.id = 'prose-link-dialog'
  dialog.setAttribute('aria-labelledby', 'prose-link-title')
  const form = el('form'), head = el('div', 'editor-head'), title = el('h2', '', existing ? '編輯連結' : '插入連結')
  title.id = 'prose-link-title'
  head.append(title)
  const body = el('div', 'editor-scroll link-fields')
  const input = (name, id, value) => {
    const label = el('label', '', name), control = el('input')
    control.id = id
    control.value = value
    label.htmlFor = id
    label.append(control)
    body.append(label)
    return control
  }
  const name = input('顯示文字（選填）', 'prose-link-label', existing?.explicit ? existing.label : webUrl(selected) ? '' : selected)
  const address = input('網址', 'prose-link-url', existing?.url || webUrl(selected) || '')
  address.type = 'url'
  address.required = true
  address.placeholder = 'https://example.com/manual'
  name.placeholder = '留空時顯示網址'
  const hint = el('p', 'editor-tip', '支援 http:// 與 https:// 網址，連結會在新分頁開啟。')
  const preview = el('div', 'link-dialog-preview'), error = el('p', 'link-error')
  preview.setAttribute('aria-label', '連結預覽')
  error.setAttribute('role', 'alert')
  body.append(hint, preview, error)
  const foot = el('div', 'link-dialog-actions'), cancel = el('button', '', '取消'), apply = el('button', 'primary', '套用連結')
  cancel.type = 'button'
  apply.type = 'submit'
  cancel.onclick = () => dialog.close()
  const commit = value => {
    // Never apply offsets from another node or a refreshed collaboration draft.
    if (!field.isConnected || field.value !== original) {
      error.textContent = '內容已變更，請關閉後重新選取要編輯的文字。'
      return
    }
    field.setRangeText(value, existing?.start ?? start, existing?.end ?? end, 'end')
    field.dispatchEvent(new Event('input', { bubbles: true }))
    dialog.close()
    field.focus({ preventScroll: true })
  }
  if (existing) {
    const remove = el('button', 'remove-prose-link', '移除連結')
    remove.type = 'button'
    remove.onclick = () => commit(unlinkedText(name.value.trim() || existing.label))
    foot.append(remove)
  }
  foot.append(cancel, apply)
  const update = () => {
    const valid = webUrl(address.value)
    error.textContent = address.value && !valid ? '請輸入完整的 http:// 或 https:// 網址（不含空白或帳密）。' : ''
    address.setAttribute('aria-invalid', String(!!address.value && !valid))
    apply.disabled = !valid
    preview.replaceChildren(el('small', '', '預覽'))
    if (valid) preview.append(renderInline(linkMarkup(name.value, valid)))
    else preview.append(el('span', '', '填入網址後顯示連結效果'))
  }
  name.oninput = address.oninput = update
  form.onsubmit = event => {
    event.preventDefault()
    if (webUrl(address.value)) commit(linkMarkup(name.value, address.value))
  }
  form.append(head, body, foot)
  dialog.append(form)
  dialog.onclose = () => dialog.remove()
  document.body.append(dialog)
  update()
  dialog.showModal()
  address.focus()
}

export function enhanceProseField(field) {
  if (field.closest('.prose-field')) return
  const label = field.parentElement, wrapper = el('div', 'prose-field' + (label.classList.contains('wide') ? ' wide' : ''))
  label.before(wrapper)
  wrapper.append(label)
  const tools = el('div', 'prose-field-tools'), button = el('button', 'insert-prose-link')
  button.type = 'button'
  button.append(linkIcon(), document.createTextNode('連結'))
  button.title = '選取文字或將游標放在連結內，插入或編輯連結'
  button.setAttribute('aria-label', '插入或編輯連結')
  button.onclick = () => openLinkEditor(field)
  const hint = el('small', '', '貼上網址可自動辨識；選取文字可自訂連結名稱。')
  tools.append(button, hint)
  const details = el('details', 'prose-preview'), summary = el('summary', '', '預覽'), content = el('div', 'prose')
  details.append(summary, content)
  const update = () => content.replaceChildren(renderBody(field.value))
  field.addEventListener('input', update)
  details.addEventListener('toggle', update)
  wrapper.append(tools, details)
}

export function bindProseLinks() {
  for (const id of ['node-description', 'node-note', 'node-expect']) enhanceProseField($(id))
  $('node-form').addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && event.target.matches('.prose-field textarea')) {
      event.preventDefault()
      openLinkEditor(event.target)
    }
  })
  window.addEventListener('studio-edit-target', () => {
    $('prose-link-dialog')?.close()
    for (const preview of document.querySelectorAll('.prose-preview')) preview.open = false
  })
}
