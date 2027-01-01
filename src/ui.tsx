import { useEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { Circle, Minus, Square, Triangle, Type, Plus, ChevronDown, Group } from 'lucide-react'
import { makeMinimap, makeObjectives, makeShape, makeSubCount, makeText, shapes, type Layer } from './model'
import { ListChecks, MapPinned, Film, ImagePlus, Link2, Users } from 'lucide-react'
import { mediaDialog } from './mediaDialog'
import { insert } from './store'

export function IconButton({
  label,
  children,
  className = '',
  ...args
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" title={label} aria-label={label} className={'icon ' + className} {...args}>
      {children}
    </button>
  )
}
export function Menu({
  close,
  at,
  children,
  trigger,
}: {
  close: () => void
  at: { x: number; y: number }
  children: ReactNode
  trigger?: RefObject<HTMLButtonElement | null>
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const out = (e: Event) => {
      if (!ref.current?.contains(e.target as Node) && !trigger?.current?.contains(e.target as Node)) close()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    document.addEventListener('pointerdown', out, true)
    document.addEventListener('keydown', key, true)
    window.addEventListener('resize', close)
    ref.current?.querySelector('button')?.focus()
    return () => {
      document.removeEventListener('pointerdown', out, true)
      document.removeEventListener('keydown', key, true)
      window.removeEventListener('resize', close)
    }
  }, [close, trigger])
  return createPortal(
    <div
      ref={ref}
      className="menu"
      role="menu"
      style={{
        left: Math.min(innerWidth - 218, at.x),
        top: at.y > innerHeight - 350 ? undefined : at.y,
        bottom: at.y > innerHeight - 350 ? innerHeight - at.y + 46 : undefined,
      }}
      onClick={(e) => {
        e.stopPropagation()
        if ((e.target as HTMLElement).closest('button')) close()
      }}
    >
      {children}
    </div>,
    document.body,
  )
}
export function Dropdown({
  label,
  children,
  trigger,
  className = 'icon',
  alignRight = false,
}: {
  label: string
  children: ReactNode
  trigger: ReactNode
  className?: string
  alignRight?: boolean
}) {
  const [at, show] = useState<{ x: number; y: number } | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  return (
    <>
      <button
        ref={button}
        className={className}
        title={label}
        aria-label={label}
        aria-expanded={!!at}
        onClick={(e) => {
          e.stopPropagation()
          const b = e.currentTarget.getBoundingClientRect()
          show(at ? null : { x: alignRight ? b.right - 210 : b.left, y: b.bottom + 6 })
        }}
      >
        {trigger}
      </button>
      {at && (
        <Menu at={at} trigger={button} close={() => show(null)}>
          {children}
        </Menu>
      )}
    </>
  )
}
const shapeIcons = {
  Rectangle: Square,
  Circle,
  Ellipse: Circle,
  Line: Minus,
  Triangle,
}
export function LayerIcon({ l }: { l: Layer }) {
  const Icon =
    l.type === 'text'
      ? Type
      : l.type === 'group'
        ? Group
        : l.type === 'media'
          ? Film
          : l.type === 'minimapHud'
            ? MapPinned
            : l.type === 'objectives'
              ? ListChecks
              : l.type === 'subCount'
                ? Users
                : shapeIcons[l.kind]
  return <Icon />
}
export function AddMenu({ small = false }: { small?: boolean }) {
  return (
    <Dropdown
      label={small ? 'Add shape' : 'Add overlay'}
      className={small ? 'tool shapes' : 'add-overlay'}
      trigger={
        small ? (
          <>
            <Square />
            <ChevronDown size={13} />
          </>
        ) : (
          <>
            <Plus />
            Add overlay
            <ChevronDown size={14} />
          </>
        )
      }
    >
      {!small && (
        <>
          <button onClick={() => insert([makeText()])}>
            <Type />
            Text
          </button>
          <button onClick={() => mediaDialog({ tab: 'file' })}>
            <ImagePlus />
            Image or video
          </button>
          <button onClick={() => mediaDialog({ tab: 'link' })}>
            <Link2 />
            Video or media link
          </button>
          <button onClick={() => insert([makeMinimap()])}>
            <MapPinned />
            Minimap HUD
          </button>
          <button onClick={() => insert([makeObjectives()])}>
            <ListChecks />
            Objectives
          </button>
          <button onClick={() => insert([makeSubCount()])}>
            <Users />
            YouTube Live Sub Count
          </button>
          <hr />
        </>
      )}
      {shapes.map((kind) => {
        const Icon = shapeIcons[kind]
        return (
          <button key={kind} onClick={() => insert([makeShape(kind)])}>
            <Icon style={{ transform: kind === 'Ellipse' ? 'scaleY(.72)' : '' }} />
            {kind}
          </button>
        )
      })}
    </Dropdown>
  )
}
