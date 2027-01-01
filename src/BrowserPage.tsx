import { useEffect, useRef, useState } from 'react'
import type { MediaLayer } from './model'

export function BrowserPage({ layer, token, wid }: { layer: MediaLayer; token?: string; wid?: string }) {
  const image = useRef<HTMLImageElement>(null)
  const [error, setError] = useState('')
  const { id, source, reload } = layer
  const width = Math.min(3840, Math.round(layer.w))
  const height = Math.min(2160, Math.round(layer.h))
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    async function stream() {
      setError('')
      try {
        const response = await fetch('/api/browser-source', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Layercast': '1' },
          body: JSON.stringify({ url: source, width, height, id, token, wid }),
          signal,
        })
        if (!response.ok || !response.body) throw Error()
        const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
        let buffer = ''
        while (!signal.aborted) {
          const { value, done } = await reader.read()
          if (done) throw Error()
          buffer += value
          const end = buffer.lastIndexOf('\n')
          if (end === -1) continue
          const frame = buffer.slice(buffer.lastIndexOf('\n', end - 1) + 1, end)
          buffer = buffer.slice(end + 1)
          if (image.current) image.current.src = 'data:image/jpeg;base64,' + frame
        }
      } catch {
        if (!signal.aborted) {
          image.current?.removeAttribute('src')
          setError('Page unavailable. Check the URL and Chrome installation on the server.')
        }
      }
    }
    const timer = window.setTimeout(stream, 350)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [id, source, reload, width, height, token, wid])
  return (
    <>
      <img
        ref={image}
        alt=""
        draggable={false}
        data-browser-page
        style={{ width: '100%', height: '100%', display: error ? 'none' : 'block' }}
      />
      {error && !token && (
        <div role="alert" style={{ color: 'white', background: '#222', fontSize: 26, padding: 16 }}>
          {error}
        </div>
      )}
    </>
  )
}
