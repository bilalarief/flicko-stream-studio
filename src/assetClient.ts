import { uid } from './model'
import { formats } from './mediaSchema'

export function localFile(id: string, file?: File): Promise<File> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('layercast-media', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('assets')
    request.onerror = () => reject(new Error('Device storage is unavailable'))
    request.onsuccess = () => {
      const db = request.result,
        tx = db.transaction('assets', file ? 'readwrite' : 'readonly')
      const store = tx.objectStore('assets')
      const op = file ? store.put(file, id) : store.get(id)
      tx.oncomplete = () => {
        db.close()
        if (op.result) resolve(file || op.result)
        else reject(new Error('Missing local media'))
      }
      tx.onabort = () => {
        db.close()
        reject(new Error('Device storage is full'))
      }
    }
  })
}
async function dimensions(file: File): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(file)
  try {
    if (file.type.startsWith('image')) {
      const img = new Image()
      img.src = url
      await img.decode()
      return { width: img.naturalWidth, height: img.naturalHeight }
    }
    const video = document.createElement('video')
    video.preload = 'metadata'
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve()
      video.onerror = () => reject(new Error('Unsupported or damaged video'))
      video.src = url
    })
    return { width: video.videoWidth, height: video.videoHeight }
  } finally {
    URL.revokeObjectURL(url)
  }
}
export async function upload(file: File, wid?: string, demo = false) {
  const mb = demo ? 8 : 100
  if (!formats.includes(file.type) || file.size > mb * 1024 * 1024)
    throw Error('Choose PNG, JPG, WebP, GIF, MP4 or WebM up to ' + mb + ' MB')
  const { width, height } = await dimensions(file)
  if (!width || !height || width * height > 40000000) throw Error('Media is too large or unreadable')
  if (!wid) {
    const id = uid()
    await localFile(id, file)
    return 'asset:' + id + ':' + file.type.split('/')[0]
  }
  const { api } = await import('./remote')
  const q = new URLSearchParams({ name: file.name, width: String(width), height: String(height) })
  const result = await api<{ source: string }>('/w/' + wid + '/assets?' + q, file)
  return result.source
}
