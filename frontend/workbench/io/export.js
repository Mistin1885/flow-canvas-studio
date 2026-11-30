import { safeData } from '../graph/json.js'
import { portableDocument } from './template.js'
import { downloadFile, exportGraph } from './graph.js'
import { displayState, displayDefaults, studioFrame } from '../display/preferences.js'
import { diagramState } from '../diagram/state.js'
import { $ } from '../ui/dom.js'
import { say } from '../ui/toast.js'

function snapshotWorkspace(graph = exportGraph()) {
  const page = portableDocument()
  const preferences = {
    ...(studioFrame ? displayDefaults : displayState.prefs),
    theme: studioFrame ? 'light' : diagramState.theme,
    copyId: Date.now().toString(36) + '-' + Math.random().toString(36).slice(2),
  }
  page.querySelector('#playbook-data').textContent = safeData(graph)
  page.querySelector('#display-preferences').textContent = safeData(preferences)
  return '<!DOCTYPE html>\n' + page.outerHTML
}

function saveWorkspaceHtml() {
  const graph = exportGraph()
  const save = (document) => {
    downloadFile(snapshotWorkspace(document), 'flow-canvas.html', 'text/html;charset=utf-8')
    // A hosted download must not clear the autosave status. Standalone exports
    // are synchronous and retain their original manifest through every edit.
    if (!studioFrame) {
      diagramState.debugDirty = false
      $('workspace-save-state').textContent = '已下載目前流程'
    }
    say('已下載流程、來源資料與顯示設定')
  }
  if (studioFrame) {
    window.dispatchEvent(new CustomEvent('studio-export-html', {
      cancelable: true, detail: { graph, save },
    }))
  } else save(graph)
}

function bindExports() {
  window.T1Workbench = { saveHtml: saveWorkspaceHtml, snapshot: snapshotWorkspace }
  $('workspace-save').onclick = saveWorkspaceHtml
  $('debug-export').onclick = () => {
    if (studioFrame) {
      const event = new CustomEvent('studio-export', { cancelable: true })
      if (!window.dispatchEvent(event)) return
    }
    downloadFile(safeData(exportGraph()), 'flow-canvas.json', 'application/json;charset=utf-8')
    say('已匯出節點詳情與完整流程連線')
  }
  $('debug-help').onclick = () => $('graph-help').showModal()
  $('help-close').onclick = () => $('graph-help').close()
}

export { bindExports }
