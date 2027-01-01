import { useState, type DragEvent, type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Copy,
  Ellipsis,
  Eye,
  EyeOff,
  GripVertical,
  Group,
  Keyboard,
  Layers3,
  LockKeyhole,
  LockKeyholeOpen,
  Pencil,
  Play,
  Plus,
  Trash2,
  Ungroup,
} from 'lucide-react'
import { current, type Layer, type Scene } from './model'
import {
  addScene,
  commit,
  duplicate,
  group,
  moveLayer,
  patch,
  remove,
  reorder,
  select,
  selected,
  set,
  switchScene,
  showLayer,
  toggleLayer,
  ungroup,
  useEditor,
} from './store'
import { AddMenu, Dropdown, IconButton, LayerIcon, Menu } from './ui'
import { TriangleAlert } from 'lucide-react'
import { Playback, usePlayback } from './MediaView'
import { useRoom } from './remote'
import { Renderer } from './Renderer'

export function Rename({ value, done }: { value: string; done: (v: string) => void }) {
  return (
    <input
      autoFocus
      aria-label="Rename"
      defaultValue={value}
      maxLength={120}
      onFocus={(e) => e.target.select()}
      onClick={(e) => e.stopPropagation()}
      onBlur={(e) => done(e.target.value.trim() || value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          e.currentTarget.value = value
          e.currentTarget.blur()
        }
      }}
    />
  )
}

function Actions({
  l,
  index,
  count,
  rename,
}: {
  l: Layer
  index: number
  count: number
  rename: () => void
}) {
  const items = selected()
  return (
    <>
      <button disabled={l.locked} onClick={rename}>
        <Pencil />
        Rename
      </button>
      <button onClick={() => duplicate()}>
        <Copy />
        Duplicate
      </button>
      <button disabled={l.locked || !index} onClick={() => moveLayer(index, index - 1)}>
        <ArrowUp />
        Move up
      </button>
      <button disabled={l.locked || index === count - 1} onClick={() => moveLayer(index, index + 1)}>
        <ArrowDown />
        Move down
      </button>
      {items.length === 1 && l.type === 'group' && (
        <button disabled={l.locked} onClick={ungroup}>
          <Ungroup />
          Ungroup
        </button>
      )}
      {items.length > 1 && (
        <button disabled={items.some((a) => a.locked || a.type === 'group')} onClick={group}>
          <Group />
          Group layers
        </button>
      )}
      <hr />
      <button className="danger" disabled={items.every((l) => l.locked)} onClick={remove}>
        <Trash2 />
        Delete
      </button>
    </>
  )
}
function OrderRow({
  children,
  index,
  kind,
  move,
  disabled = false,
}: {
  children: ReactNode
  index: number
  kind: string
  move: (a: number, b: number) => void
  disabled?: boolean
}) {
  const [over, hover] = useState('')
  const key = 'application/x-layercast-' + kind
  function drag(e: DragEvent) {
    if (!e.dataTransfer.types.includes(key)) return
    e.preventDefault()
    const box = e.currentTarget.getBoundingClientRect()
    if (e.type === 'dragover') hover(e.clientY < box.y + box.height / 2 ? 'before' : 'after')
    else {
      const from = Number(e.dataTransfer.getData(key))
      const to = index + (over === 'after' ? 1 : 0)
      move(from, to > from ? to - 1 : to)
      hover('')
    }
  }
  return (
    <div
      className={'order ' + over}
      draggable={!disabled}
      onDragStart={(e) => {
        e.dataTransfer.setData(key, String(index))
        e.dataTransfer.effectAllowed = 'move'
      }}
      onDragOver={drag}
      onDragLeave={() => hover('')}
      onDrop={drag}
    >
      {children}
    </div>
  )
}

function MediaWarning({ id }: { id: string }) {
  const output = useRoom((s) => s.playback[id]?.error)
  const local = usePlayback((s) => s[id]?.error)
  return output || local ? (
    <span title={output || local} className="danger">
      <TriangleAlert size={14} />
    </span>
  ) : null
}
export function Sidebar({ header }: { header?: ReactNode }) {
  const { project, selection } = useEditor()
  const layers = current(project).layers
  const owner = useRoom((s) => !s.state || s.state.user.role === 'owner')
  const [rename, edit] = useState('')
  const [context, menu] = useState<{ x: number; y: number; id: string } | null>(null)
  const [expanded, toggle] = useState<string[]>([])
  const moveScene = (i: number, j: number) => commit({ ...project, scenes: reorder(project.scenes, i, j) })
  function renameScene(s: Scene, name: string) {
    if (name !== s.name)
      commit({ ...project, scenes: project.scenes.map((a) => (s.id === a.id ? { ...s, name } : a)) })
    edit('')
  }
  return (
    <aside className="sidebar">
      {header}
      <section className="scene-section">
        <div className="heading">
          <h2>Scenes</h2>
          {owner && (
            <IconButton label="New scene" onClick={() => addScene()}>
              <Plus />
            </IconButton>
          )}
        </div>
        <div className="scene-list">
          {project.scenes.map((s, index) => (
            <OrderRow
              key={s.id}
              index={index}
              kind="scene"
              move={moveScene}
              disabled={!owner || rename === s.id}
            >
              <div
                className={'scene-row row' + (s.id === project.active ? ' chosen' : '')}
                onClick={() => switchScene(s.id)}
                onDoubleClick={() => owner && edit(s.id)}
              >
                <div className="thumb">
                  <Playback.Provider value={{ thumbnail: true }}>
                    <Renderer scene={s} scale={48 / 1920} />
                  </Playback.Provider>
                </div>
                {rename === s.id ? (
                  <Rename value={s.name} done={(name) => renameScene(s, name)} />
                ) : (
                  <button className="row-name">{s.name}</button>
                )}
                {owner && (
                  <Dropdown label={s.name + ' options'} trigger={<Ellipsis />}>
                    <button onClick={() => edit(s.id)}>
                      <Pencil />
                      Rename
                    </button>
                    <button onClick={() => addScene(s)}>
                      <Copy />
                      Duplicate scene
                    </button>
                    <button disabled={!index} onClick={() => moveScene(index, index - 1)}>
                      <ArrowUp />
                      Move up
                    </button>
                    <button
                      disabled={index === project.scenes.length - 1}
                      onClick={() => moveScene(index, index + 1)}
                    >
                      <ArrowDown />
                      Move down
                    </button>
                    <hr />
                    <button
                      className="danger"
                      disabled={project.scenes.length === 1}
                      onClick={() => {
                        set({ dialog: 'deleteScene', deleteId: s.id })
                      }}
                    >
                      <Trash2 />
                      Delete scene
                    </button>
                  </Dropdown>
                )}
              </div>
            </OrderRow>
          ))}
        </div>
      </section>
      <section className="layers">
        <div className="heading">
          <h2>Layers</h2>
          <span className="count">{layers.length}</span>
          <span className="spacer" />
          <Layers3 size={16} />
        </div>
        <AddMenu />
        <div className="layer-list">
          {layers.length === 0 && <div className="empty">Add a shape or text to get started.</div>}
          {layers.map((l, index) => {
            const chosen = selection.includes(l.id)
            const expandedGroup = l.type === 'group' && expanded.includes(l.id)
            return (
              <OrderRow
                key={l.id}
                index={index}
                kind="layer"
                move={moveLayer}
                disabled={l.locked || rename === l.id}
              >
                <div
                  className={'layer-row row' + (chosen ? ' chosen' : '') + (l.visible ? '' : ' muted')}
                  onClick={(e) =>
                    select(
                      e.shiftKey
                        ? chosen
                          ? selection.filter((id) => id !== l.id)
                          : [...selection, l.id]
                        : [l.id],
                    )
                  }
                  onContextMenu={(e) => {
                    e.preventDefault()
                    if (!chosen) select([l.id])
                    menu({ x: e.clientX, y: e.clientY, id: l.id })
                  }}
                >
                  {l.type === 'group' ? (
                    <IconButton
                      label={'Expand ' + l.name}
                      className="disclose"
                      onClick={(e) => {
                        e.stopPropagation()
                        toggle(expandedGroup ? expanded.filter((id) => id !== l.id) : [...expanded, l.id])
                      }}
                    >
                      {expandedGroup ? <ChevronDown /> : <ChevronRight />}
                    </IconButton>
                  ) : (
                    <GripVertical className="grip" />
                  )}
                  <LayerIcon l={l} />
                  {rename === l.id ? (
                    <Rename
                      value={l.name}
                      done={(name) => {
                        if (name !== l.name) patch(l.id, { name })
                        edit('')
                      }}
                    />
                  ) : (
                    <button
                      className="row-name"
                      title={l.name}
                      onDoubleClick={() => {
                        if (!l.locked) edit(l.id)
                      }}
                    >
                      {l.name}
                    </button>
                  )}
                  {l.entrance && (
                    <IconButton
                      label={(l.visible ? 'Replay ' : 'Reveal ') + l.name}
                      onClick={(e) => {
                        e.stopPropagation()
                        showLayer(l)
                      }}
                    >
                      <Play />
                    </IconButton>
                  )}
                  {l.type === 'media' && <MediaWarning id={l.id} />}
                  <IconButton
                    label={(l.locked ? 'Unlock ' : 'Lock ') + l.name}
                    className={l.locked ? 'latched' : 'unlock'}
                    onClick={(e) => {
                      e.stopPropagation()
                      patch(l.id, { locked: !l.locked })
                    }}
                  >
                    {l.locked ? <LockKeyhole /> : <LockKeyholeOpen />}
                  </IconButton>
                  <IconButton
                    label={(l.visible ? 'Hide ' : 'Show ') + l.name}
                    onClick={(e) => {
                      e.stopPropagation()
                      toggleLayer(l)
                    }}
                  >
                    {l.visible ? <Eye /> : <EyeOff />}
                  </IconButton>
                </div>
                {expandedGroup &&
                  l.children.map((c) => (
                    <div key={c.id} className="child">
                      <LayerIcon l={c} />
                      {c.name}
                    </div>
                  ))}
                {context?.id === l.id && (
                  <Menu at={context} close={() => menu(null)}>
                    <Actions l={l} index={index} count={layers.length} rename={() => edit(l.id)} />
                  </Menu>
                )}
              </OrderRow>
            )
          })}
        </div>
      </section>
      <button className="shortcuts" onClick={() => set({ dialog: 'shortcuts' })}>
        <Keyboard />
        Keyboard shortcuts
      </button>
    </aside>
  )
}
