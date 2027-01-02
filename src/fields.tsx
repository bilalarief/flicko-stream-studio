import { useEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, Info, X } from 'lucide-react'
import { round, clamp } from './model'
type NumberProps = {
  label: string
  value: number
  change: (v: number) => void
  min?: number
  max?: number
  step?: number
  prefix?: ReactNode
  suffix?: string
}
export function NumberBox({
  label,
  value,
  change,
  min = -100000,
  max = 100000,
  step = 1,
  prefix,
  suffix,
}: NumberProps) {
  const [draft, edit] = useState<string | null>(null)
  return (
    <label className="field" title={label}>
      {prefix && <span>{prefix}</span>}
      <input
        aria-label={label}
        type="number"
        min={min}
        max={max}
        step={step}
        value={draft ?? round(value)}
        onFocus={(e) => e.target.select()}
        onBlur={() => edit(null)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        onChange={(e) => {
          edit(e.target.value)
          if (Number.isFinite(e.target.valueAsNumber)) change(clamp(e.target.valueAsNumber, min, max))
        }}
      />
      {suffix && <span>{suffix}</span>}
    </label>
  )
}
export function Slider({ label, value, change, min = 0, max = 100, step = 1 }: NumberProps) {
  const pct = max > min ? clamp((value - min) / (max - min), 0, 1) : 0
  return (
    <div className="slider">
      <span>{label}</span>
      <div className="slider-track" style={{ '--pct': pct } as CSSProperties}>
        <div className="slider-fill" aria-hidden="true" />
        <div className="slider-thumb" aria-hidden="true" />
        <input
          type="range"
          aria-label={label + ' slider'}
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(e) => change(+e.target.value)}
        />
      </div>
      <NumberBox label={label} value={value} min={min} max={max} step={step} change={change} suffix="%" />
    </div>
  )
}
export function Color({
  label,
  value,
  change,
  rgb = false,
}: {
  label: string
  value: string
  change: (value: string) => void
  rgb?: boolean
}) {
  const [draft, edit] = useState<string | null>(null)
  const [channels, show] = useState(false)
  return (
    <>
      <div className="color">
        <span>{label}</span>
        <div className="field">
          <input
            aria-label={label + ' picker'}
            type="color"
            value={value}
            onChange={(e) => change(e.target.value)}
          />
          <input
            aria-label={label + ' HEX'}
            value={draft ?? value.toUpperCase()}
            onBlur={() => edit(null)}
            onFocus={(e) => e.target.select()}
            maxLength={7}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
            onChange={(e) => {
              edit(e.target.value)
              if (/^#?[a-f0-9]{6}$/i.test(e.target.value)) change('#' + e.target.value.replace('#', ''))
            }}
          />
        </div>
        {rgb && (
          <button aria-pressed={channels} onClick={() => show(!channels)}>
            RGB
          </button>
        )}
      </div>
      {channels && (
        <div className="row">
          {['R', 'G', 'B'].map((key, i) => {
            const pos = 1 + i * 2
            return (
              <NumberBox
                key={key}
                prefix={key}
                label={label + ' ' + key}
                value={parseInt(value.slice(pos, pos + 2), 16)}
                min={0}
                max={255}
                change={(v) =>
                  change(
                    value.slice(0, pos) + Math.round(v).toString(16).padStart(2, '0') + value.slice(pos + 2),
                  )
                }
              />
            )
          })}
        </div>
      )}
    </>
  )
}
export function Section({
  title,
  children,
  collapsed = false,
  info,
}: {
  title: string
  children: ReactNode
  collapsed?: boolean
  info?: ReactNode
}) {
  const [open, toggle] = useState(!collapsed)
  const [help, setHelp] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (help) dialog.current?.showModal()
  }, [help])
  return (
    <section className="section">
      <div className="section-head">
        <button className="section-title" aria-expanded={open} onClick={() => toggle(!open)}>
          {title}
          <ChevronDown />
        </button>
        {info && (
          <button
            type="button"
            className="icon info-trigger"
            title={title + ' info'}
            aria-label={title + ' info'}
            onClick={() => setHelp(true)}
          >
            <Info />
          </button>
        )}
      </div>
      {open && children}
      {help &&
        info &&
        createPortal(
          <dialog
            ref={dialog}
            className="info-modal"
            aria-label={title + ' info'}
            onClose={() => setHelp(false)}
            onClick={(e) => {
              if (e.target === e.currentTarget) dialog.current?.close()
            }}
          >
            <div className="heading">
              <h2>{title} info</h2>
              <button
                type="button"
                className="icon"
                aria-label="Close"
                onClick={() => dialog.current?.close()}
              >
                <X />
              </button>
            </div>
            <div className="info-body">{info}</div>
            <div className="actions">
              <button className="primary" onClick={() => dialog.current?.close()}>
                Got it
              </button>
            </div>
          </dialog>,
          document.body,
        )}
    </section>
  )
}
