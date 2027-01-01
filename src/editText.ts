import { anchoredSize } from './geometry'
import { clamp, type TextLayer } from './model'
import { patch } from './store'

// Measure the rendered font in scene coordinates before committing a single undoable edit.
export function editText(layer: TextLayer, content: string, wrap = layer.wrap) {
  const text = document.querySelector<HTMLElement>(`.board [data-layer="${layer.id}"] .text-content`)
  const key = wrap === layer.wrap ? 'content' : 'wrap'
  if (!text || layer.ratio) return patch(layer.id, { content, wrap }, key)

  const measure = text.cloneNode(false) as HTMLElement
  measure.style.position = 'absolute'
  measure.style.visibility = 'hidden'
  measure.style.whiteSpace = wrap ? 'pre-wrap' : 'pre'
  measure.style.width = wrap ? Math.max(1, layer.w - 2 * layer.padding) + 'px' : 'max-content'
  measure.textContent = content + (content === '' || content.endsWith('\n') ? '\u200b' : '')
  text.after(measure)
  const padding = 2 * layer.padding
  const width = wrap ? layer.w : clamp(measure.offsetWidth + padding + 2, 2, 20000)
  const height = clamp(measure.offsetHeight + padding, 1, 20000)
  measure.remove()
  const { x, y, w, h } = anchoredSize(layer, width, height, false)
  patch(layer.id, { x, y, w, h, content, wrap }, key)
}
