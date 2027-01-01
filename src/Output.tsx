import { useEffect, useState } from 'react'
import { FullScene } from './Renderer'
import { Playback } from './MediaView'
import { clock } from './media'
import type { Output as State } from './protocol'
import { subscribeOutput, supabaseEnabled } from './supabaseBackend'

export function Output({ token }: { token: string }) {
  const [output, show] = useState<State | null>(null)
  const [generation, reload] = useState(0)
  useEffect(() => {
    if (supabaseEnabled) {
      return subscribeOutput(
        token,
        (s) => {
          clock(s.now)
          show(s)
        },
        () => show(null),
      )
    }
    let stream: EventSource,
      timer: number,
      disposed = false,
      interrupted = false
    function connect() {
      stream = new EventSource('/api/output/' + token)
      stream.addEventListener('scene', (e) => {
        const s: State = JSON.parse(e.data)
        if (interrupted) {
          reload((n) => n + 1)
          interrupted = false
        }
        clock(s.now)
        show(s)
      })
      stream.addEventListener('revoked', () => {
        stream.close()
        show(null)
      })
      stream.onerror = () => {
        interrupted = true
        if (!disposed && stream.readyState === EventSource.CLOSED) timer = window.setTimeout(connect, 3000)
      }
    }
    connect()
    return () => {
      disposed = true
      stream.close()
      clearTimeout(timer)
    }
  }, [token])
  return output?.scene ? (
    <Playback.Provider value={{ token }}>
      <FullScene key={generation} scene={output.scene} />
    </Playback.Provider>
  ) : null
}
