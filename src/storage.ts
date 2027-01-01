import { projectSchema, type Project } from './model'
const draftKey = 'layercast:draft:1',
  saveKey = 'layercast:saved:1',
  previewKey = 'layercast:preview:1'

export function decode(json: string) {
  if (json.length > 8_000_000) throw Error('Project is too large')
  return projectSchema.parse(JSON.parse(json))
}
export function read(which: 'draft' | 'saved' | 'preview') {
  try {
    const json =
      which === 'preview'
        ? sessionStorage.getItem(previewKey)
        : localStorage.getItem(which === 'draft' ? draftKey : saveKey)
    return json ? decode(json) : null
  } catch {
    return null
  }
}
export function write(p: Project, save = false) {
  const json = JSON.stringify(projectSchema.parse(p))
  localStorage.setItem(draftKey, json)
  if (save) localStorage.setItem(saveKey, json)
}
export function download(p: Project) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' }))
  const a = document.createElement('a')
  a.download = p.name + '.json'
  a.href = url
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
export function openPreview(p: Project) {
  // A new same-origin tab gets an independent copy of the opener's session storage.
  sessionStorage.setItem(
    'preview-workspace',
    location.pathname.match(/^\/(?:studio|mobile)\/([a-f0-9-]+)$/)?.[1] || '',
  )
  sessionStorage.setItem(previewKey, JSON.stringify(p))
  const tab = window.open('/preview', '_blank')
  if (!tab) throw Error('Allow pop-ups to open preview')
  tab.opener = null
}
