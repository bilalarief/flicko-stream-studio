import { useLayoutEffect, useRef, useState } from 'react'
import type { ObjectiveLayer } from './model'

const cuts = [1, 2, 3, 4].map((n) => '/objectives/cut-' + n + '.jpg')
const enterDuration = 450
const cutDuration = 3000
const cutInterval = 110
const revealDuration = 500
const logoHold = 450
const slideDuration = 300
const englishHold = 1500

// Native positions of the exported Figma layers on each 204px high card.
const layout = {
  Pasar: { logoWidth: 99, left: 42.5, score: 216 },
  Pita: { logoWidth: 95, left: 41.5, score: 223 },
  Tenun: { logoWidth: 91, left: 44.5, score: 209 },
}
type Phase = 'enter' | 'cuts' | 'reveal' | 'logo' | 'en' | 'id'

export function ObjectiveCompletion({
  preset,
  count,
  thumbnail,
}: {
  preset: ObjectiveLayer['preset']
  count: number
  thumbnail?: boolean
}) {
  const [phase, setPhase] = useState<Phase>(thumbnail ? 'id' : 'enter')
  const canvas = useRef<HTMLCanvasElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const { logoWidth, left, score } = layout[preset]
  const path = '/objectives/' + preset
  useLayoutEffect(() => {
    if (thumbnail) return
    const surface = canvas.current!
    const ctx = surface.getContext('2d')
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    let frame = 0
    let timer = 0
    let cancelled = false
    function showEnglish() {
      setPhase('en')
      timer = window.setTimeout(() => setPhase('id'), englishHold + (motion.matches ? 0 : slideDuration))
    }
    if (!ctx || motion.matches) {
      showEnglish()
    } else {
      const images = cuts.map((src) => {
        const img = new Image()
        img.src = src
        return img
      })
      const assets = [...images, ...root.current!.querySelectorAll('img')]
      let start: number | undefined
      let stage: Phase = 'enter'
      let lastCut = -1
      const { width, height } = surface
      const size = 48
      const span = width + height + 4 * size
      const reached = (x: number, y: number, progress: number) => {
        const offset = (((x / size) * 7 + (y / size) * 3) % 5) * size
        return x + y + offset <= progress * span
      }
      function setStage(next: Phase) {
        if (stage === next) return
        stage = next
        setPhase(next)
      }
      function draw(now: number) {
        start ??= now
        const elapsed = now - start
        if (elapsed < enterDuration) {
          // Block-reveal in the looping cuts diagonally over transparency.
          const index = Math.floor(elapsed / cutInterval) % images.length
          const progress = elapsed / enterDuration
          ctx!.clearRect(0, 0, width, height)
          ctx!.save()
          ctx!.beginPath()
          for (let y = 0; y < height; y += size) {
            for (let x = 0; x < width; x += size) {
              if (reached(x, y, progress)) ctx!.rect(x, y, size, size)
            }
          }
          ctx!.clip()
          ctx!.drawImage(images[index], 0, 0, width, height)
          ctx!.restore()
          surface.dataset.cut = String(index + 1)
          lastCut = index
        } else if (elapsed < cutDuration) {
          const enteredCuts = stage !== 'cuts'
          setStage('cuts')
          const index = Math.floor(elapsed / cutInterval) % images.length
          if (enteredCuts || index !== lastCut) {
            ctx!.drawImage(images[index], 0, 0, width, height)
            surface.dataset.cut = String(index + 1)
            lastCut = index
          }
        } else if (elapsed < cutDuration + revealDuration) {
          setStage('reveal')
          const progress = (elapsed - cutDuration) / revealDuration
          const freeze = lastCut < 0 ? 0 : lastCut
          // Remove blocks of the last cut diagonally to expose the centered logo below.
          ctx!.drawImage(images[freeze], 0, 0, width, height)
          for (let y = 0; y < height; y += size) {
            for (let x = 0; x < width; x += size) {
              if (reached(x, y, progress)) ctx!.clearRect(x, y, size, size)
            }
          }
        } else {
          setStage('logo')
          timer = window.setTimeout(showEnglish, logoHold)
          return
        }
        frame = requestAnimationFrame(draw)
      }
      Promise.all(assets.map((asset) => asset.decode())).then(
        () => {
          if (!cancelled) frame = requestAnimationFrame(draw)
        },
        () => {
          if (!cancelled) showEnglish()
        },
      )
    }
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [thumbnail])

  const complete = phase === 'en' || phase === 'id'
  const showBase = phase !== 'enter'
  const showCanvas = phase === 'enter' || phase === 'cuts' || phase === 'reveal'
  return (
    <div
      ref={root}
      className="obj-finish"
      data-phase={phase}
      role="img"
      aria-label={phase === 'id' ? 'Semua objektif selesai!' : 'All objectives complete!'}
    >
      {(['bg', 'en', 'id'] as const).map((layer) => (
        <img
          key={layer}
          className="obj-card"
          src={path + '-' + layer + '.png'}
          alt=""
          draggable={false}
          style={{ opacity: showBase && (complete ? phase === layer : layer === 'bg') ? 1 : 0 }}
        />
      ))}
      <img
        className="obj-brand"
        alt=""
        src={path + '-logo.png'}
        draggable={false}
        style={{
          width: logoWidth,
          left: complete ? left + logoWidth / 2 : '50%',
          opacity: showBase ? 1 : 0,
          transitionDuration: slideDuration + 'ms',
        }}
      />
      {complete && (
        <span className="obj-score" style={{ left: score, fontSize: count > 9 ? 15 : 18 }}>
          {count} / {count}
        </span>
      )}
      {!thumbnail && <canvas ref={canvas} width={888} height={408} hidden={!showCanvas} />}
    </div>
  )
}
