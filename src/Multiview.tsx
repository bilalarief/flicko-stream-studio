import { useContext, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { LayoutGrid, X } from 'lucide-react'
import { Playback } from './MediaView'
import { Renderer } from './Renderer'
import { WIDTH, type Scene } from './model'
import { useRoom } from './remote'
import { useEditor, switchScene } from './store'

export function Monitor({ scene, lazy = false }: { scene: Scene; lazy?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, resize] = useState(0)
  const [visible, show] = useState(!lazy)
  useEffect(() => {
    const div = ref.current!
    const size = new ResizeObserver(([entry]) => resize(entry.contentRect.width))
    size.observe(div)
    const visibility = lazy ? new IntersectionObserver(([entry]) => show(entry.isIntersecting)) : null
    visibility?.observe(div)
    return () => {
      size.disconnect()
      visibility?.disconnect()
    }
  }, [lazy])
  return (
    <div className="monitor board" ref={ref}>
      {visible && width > 0 && <Renderer scene={scene} scale={width / WIDTH} />}
    </div>
  )
}

export function Multiview({ onSelect }: { onSelect?: () => void }) {
  const [open, toggle] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const project = useEditor((s) => s.project)
  const { state, live } = useRoom()
  const playback = useContext(Playback)
  useEffect(() => {
    if (open) dialog.current?.showModal()
  }, [open])
  return (
    <>
      <button className="outline multiview-trigger" onClick={() => toggle(true)}>
        <LayoutGrid />
        Multiview
      </button>
      {open &&
        createPortal(
          <dialog
            ref={dialog}
            className="multiview"
            aria-label="Scene previews"
            onClose={() => toggle(false)}
          >
            <header>
              <h2>Scene previews</h2>
              <button className="icon" aria-label="Close previews" onClick={() => dialog.current?.close()}>
                <X />
              </button>
            </header>
            <p>
              {live
                ? 'Live editing is on. Switching scenes updates OBS immediately.'
                : 'Select a scene to open it.'}
            </p>
            <div className="scene-previews">
              <Playback.Provider value={{ ...playback, silent: true }}>
                {project.scenes.map((scene, index) => {
                  const active = scene.id === project.active
                  return (
                    <article key={scene.id} className={active ? 'active' : ''}>
                      <button
                        aria-current={active}
                        title={scene.name}
                        onClick={() => {
                          dialog.current?.close()
                          if (!active) switchScene(scene.id)
                          onSelect?.()
                        }}
                      >
                        <span>{String(index + 1).padStart(2, '0')}</span>
                        <strong>{scene.name}</strong>
                        {active && <small>Active</small>}
                        {!state?.hidden && state?.published?.id === scene.id && (
                          <small className="published">Published</small>
                        )}
                      </button>
                      <div inert>
                        <Monitor scene={scene} lazy />
                      </div>
                    </article>
                  )
                })}
              </Playback.Provider>
            </div>
          </dialog>,
          document.body,
        )}
    </>
  )
}
