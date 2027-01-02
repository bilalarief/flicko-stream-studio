import { useEffect, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  Download,
  FolderOpen,
  HardDrive,
  Layers,
  LayoutGrid,
  MousePointer2,
  SlidersHorizontal,
  Pencil,
  Play,
  Radio,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react'
import { Canvas } from './Canvas'
import { Sidebar, Rename } from './Sidebar'
import { Inspector } from './Inspector'
import { Dropdown, IconButton } from './ui'
import { makeShape, makeText } from './model'
import { localFile, upload } from './assetClient'
import { mediaIn } from './media'
import { decode, download, openPreview, read } from './storage'
import {
  commit,
  copy,
  deleteScene,
  duplicate,
  endEdit,
  get,
  group,
  history,
  insert,
  notify,
  nudge,
  remove,
  restore,
  save,
  select,
  set,
  ungroup,
  useEditor,
} from './store'
import './editor.css'
import './broadcast.css'
import { MediaDialog } from './MediaControls'
import { useRoom, workspaceId } from './remote'
import { Actions, Connection, Conflict, Settings } from './Controls'

const shortcuts = [
  ['Select / Pan', 'V / H'],
  ['Temporary pan', 'Space + drag'],
  ['Add rectangle / text', 'R / T'],
  ['Multi-select', 'Shift + click'],
  ['Deselect', 'Esc'],
  ['Move 1 / 10 px', 'Arrows / Shift + arrows'],
  ['Constrain resize or rotation', 'Shift + drag'],
  ['Suspend snapping', 'Alt + drag'],
  ['Undo / Redo', 'Ctrl Z / Ctrl Shift Z'],
  ['Copy / Paste', 'Ctrl C / Ctrl V'],
  ['Duplicate', 'Ctrl D'],
  ['Group / Ungroup', 'Ctrl G / Ctrl Shift G'],
  ['Delete', 'Delete'],
  ['Save project', 'Ctrl S'],
]
function keydown(e: KeyboardEvent) {
  if (
    document.querySelector('dialog[open]') ||
    e.defaultPrevented ||
    e.isComposing ||
    (e.target as Element)?.closest('input,select,textarea,[contenteditable]') ||
    get().dialog
  )
    return
  const ctrl = e.metaKey || e.ctrlKey,
    key = e.key.toLowerCase()
  if (get().gesture) return
  const actions: Record<string, () => void> = ctrl
    ? {
        z: () => history(e.shiftKey),
        y: () => history(true),
        c: copy,
        v: () => duplicate(get().clipboard),
        s: () => (workspaceId ? notify('Shared drafts save automatically') : save()),
        d: () => duplicate(),
        g: e.shiftKey ? ungroup : group,
      }
    : {
        v: () => set({ tool: 'pointer' }),
        h: () => set({ tool: 'hand' }),
        r: () => insert([makeShape('Rectangle')]),
        t: () => insert([makeText()]),
        escape: () => {
          select([])
          set({ tool: 'pointer' })
        },
        delete: remove,
        backspace: remove,
      }
  if (key.startsWith('arrow') && !ctrl) {
    const delta = e.shiftKey ? 10 : 1
    nudge(
      key === 'arrowleft' ? -delta : key === 'arrowright' ? delta : 0,
      key === 'arrowup' ? -delta : key === 'arrowdown' ? delta : 0,
    )
    e.preventDefault()
  } else if (Object.hasOwn(actions, key)) {
    e.preventDefault()
    if (!e.repeat) actions[key]()
  }
}
function ProjectHeader() {
  const { project, warning, saved } = useEditor()
  const remote = useRoom((s) => s.state)
  const live = useRoom((s) => s.live)
  const owner = !remote || remote.user.role === 'owner'
  async function importDraft() {
    if (!remote) return
    const draft = read('draft') || read('saved')
    if (!draft) return notify('There is no local project on this device')
    if (!confirm('Replace the shared draft and copy all its local media into this workspace?')) return
    try {
      const originals = get().project
      const copies = new Map<string, string>()
      for (const m of draft.scenes.flatMap(mediaIn)) {
        if (!m.source.startsWith('asset:')) continue
        if (!copies.has(m.source)) {
          const f = await localFile(m.source.split(':')[1])
          copies.set(m.source, await upload(f, remote.id, !!remote.expires))
        }
        m.source = copies.get(m.source)!
      }
      if (originals !== get().project)
        throw Error('Shared draft changed during import. Files remain in the library.')
      commit(draft, [])
      notify('Local draft imported')
    } catch (e) {
      notify((e as Error).message)
    }
  }
  const file = useRef<HTMLInputElement>(null)
  const [renaming, rename] = useState(false)
  const clean = saved === project || (!get().gesture && JSON.stringify(project) === JSON.stringify(saved))
  return (
    <header className={'project-header' + (remote ? ' remote' : '')}>
      <div className="brand-row">
        <div className="brand">
          <img alt="" src="/mark.svg" />
          Flicko
        </div>
        <span className="spacer" />
        <Dropdown
          label="Project menu"
          className="icon project-menu-btn"
          trigger={<ChevronDown size={16} />}
        >
          {owner && (
            <button onClick={() => rename(true)}>
              <Pencil />
              Rename project
            </button>
          )}
          {!remote && (
            <button onClick={restore} disabled={!saved}>
              <RotateCcw />
              Restore saved
            </button>
          )}
          {remote && owner && (
            <button disabled={live} onClick={importDraft}>
              <HardDrive />
              Import local draft
            </button>
          )}
          <hr />
          {owner && (
            <button disabled={live} onClick={() => file.current?.click()}>
              <FolderOpen />
              Open JSON
            </button>
          )}
          <button onClick={() => download(project)}>
            <Download />
            Export JSON
          </button>
          <hr />
          <a href="/demo">Start new demo</a>
        </Dropdown>
      </div>
      <div className="project-row">
        <div className="project-meta">
          {renaming ? (
            <Rename
              value={project.name}
              done={(name) => {
                rename(false)
                if (name !== project.name) commit({ ...project, name })
              }}
            />
          ) : (
            <strong className="project-title" onDoubleClick={() => owner && rename(true)}>
              {project.name}
            </strong>
          )}
          {remote ? (
            <Connection />
          ) : (
            <span className={'local' + (warning ? ' danger' : '')}>
              {warning ? (
                'Storage unavailable – export JSON'
              ) : clean ? (
                <>
                  <Check />
                  Saved locally
                </>
              ) : (
                'Local draft'
              )}
            </span>
          )}
        </div>
        {!remote && (
          <IconButton label="Save" title="Save locally (Ctrl S)" className="save-btn" onClick={save}>
            <Save />
          </IconButton>
        )}
      </div>
      <input
        type="file"
        hidden
        ref={file}
        accept=".json,application/json"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          try {
            if (f.size > 8000000) throw Error()
            commit(decode(await f.text()), [])
            notify('Project opened')
          } catch {
            notify('Invalid or oversized project file')
          }
        }}
      />
    </header>
  )
}

function StreamDock() {
  const project = useEditor((s) => s.project)
  const remote = useRoom((s) => s.state)
  return (
    <div className="stream-dock">
      <button
        className="outline dock-preview"
        onClick={() => {
          try {
            openPreview(project)
          } catch {
            notify('Enable storage and pop-ups to preview')
          }
        }}
      >
        <Play />
        Preview
      </button>
      {remote ? (
        <div className="studio-actions">
          <Actions />
        </div>
      ) : (
        <a className="primary connect" href="/demo">
          <Radio />
          Broadcast studio
        </a>
      )}
    </div>
  )
}

function Modal() {
  const { dialog, project, deleteId } = useEditor()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (dialog) ref.current?.showModal()
  }, [dialog])
  const close = () => set({ dialog: null, deleteId: undefined })
  const help = dialog === 'shortcuts'
  return dialog ? (
    <dialog ref={ref} onCancel={close}>
      <div className="heading">
        <h2>{help ? 'Keyboard shortcuts' : 'Delete scene?'}</h2>
        <IconButton label="Close" onClick={close}>
          <X />
        </IconButton>
      </div>
      {help ? (
        <>
          {shortcuts.map(([label, key]) => (
            <div key={key} className="binding">
              {label}
              <kbd>{key}</kbd>
            </div>
          ))}
          <p>On Mac, use ⌘ in place of Ctrl. Right-click a layer for more actions.</p>
        </>
      ) : (
        <>
          <p>
            Remove “{project.scenes.find((s) => s.id === deleteId)?.name}” and its layers from this project?
          </p>
          <div className="actions">
            <button onClick={close}>Cancel</button>
            <button
              className="outline danger"
              onClick={() => {
                deleteScene()
                close()
              }}
            >
              <Trash2 />
              Delete scene
            </button>
          </div>
        </>
      )}
    </dialog>
  ) : null
}
const panels = [
  ['Canvas', MousePointer2],
  ['Scenes', LayoutGrid],
  ['Layers', Layers],
  ['Properties', SlidersHorizontal],
] as const

export function Editor() {
  const [panel, setPanel] = useState('Canvas')
  const settings = useRoom((r) => r.settings)
  const notice = useEditor((s) => s.notice)
  useEffect(() => {
    const stop = (e: KeyboardEvent) => {
      if (e.key.startsWith('Arrow')) endEdit()
    }
    window.addEventListener('keydown', keydown)
    window.addEventListener('keyup', stop)
    return () => {
      window.removeEventListener('keydown', keydown)
      window.removeEventListener('keyup', stop)
    }
  }, [])
  return (
    <div className="app" data-panel={panel} onBlur={endEdit}>
      <Canvas
        onSelectOverlay={() => {
          if (window.innerWidth < 960) setPanel('Properties')
        }}
      />
      {panel !== 'Canvas' && (
        <div className="drawer-backdrop" aria-hidden="true" onClick={() => setPanel('Canvas')} />
      )}
      <Sidebar header={<ProjectHeader />} />
      <Inspector />
      <StreamDock />
      <nav className="editor-tabs" aria-label="Editor panels">
        {panels.map(([name, Icon]) => (
          <button
            key={name}
            aria-pressed={panel === name}
            onClick={() => setPanel(panel === name && name !== 'Canvas' ? 'Canvas' : name)}
          >
            <Icon />
            {name}
          </button>
        ))}
      </nav>
      <Modal />
      <MediaDialog />
      {settings && <Settings />}
      <Conflict />
      {notice && (
        <div role="status" className="notice">
          {notice}
        </div>
      )}
    </div>
  )
}
