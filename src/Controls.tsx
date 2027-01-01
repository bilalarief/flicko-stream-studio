import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { QRCodeSVG } from 'qrcode.react'
import { Copy, ExternalLink, EyeOff, Radio, Settings2, Smartphone, Trash2, X } from 'lucide-react'
import { api, base, confirmGoLive, emergency, liveMode, refresh, retry, room, update, useRoom } from './remote'
import { get, notify } from './store'
import { download } from './storage'
import { IconButton } from './ui'
import type { Access, Management, Member } from './protocol'

const outputURL = () => location.origin + '/overlay/' + room().state?.token
async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    notify('Copied to clipboard')
  } catch {
    window.prompt('Copy this address', value)
  }
}
export function Connection() {
  const { state, connected, pending, live, outputs, conflict } = useRoom()
  return (
    <span
      className={'connection ' + (connected ? 'connected' : '') + (live ? ' onair' : '')}
      title={state?.published ? 'Published scene · ' + state.published.name : 'Nothing published yet'}
    >
      <b />
      {!connected
        ? 'Connecting…'
        : conflict
          ? 'Conflict'
          : pending
            ? 'Saving…'
            : live
              ? 'Live editing'
              : state?.expires
                ? 'Demo draft'
                : 'Shared draft'}
      <span>
        {outputs} output{outputs === 1 ? '' : 's'}
      </span>
    </span>
  )
}
function GoLiveDialog() {
  const open = useRoom((s) => s.confirmLive)
  const ref = useRef<HTMLDialogElement>(null)
  const close = () => update({ confirmLive: false })
  useEffect(() => {
    if (open) ref.current?.showModal()
  }, [open])
  if (!open) return null
  return createPortal(
    <dialog ref={ref} className="confirm-live" aria-label="Go live confirmation" onCancel={close}>
      <div className="heading">
        <h2>Go live?</h2>
        <IconButton label="Close" onClick={close}>
          <X />
        </IconButton>
      </div>
      <p>
        Publish the active scene now, replay its animations, and send subsequent edits directly to the OBS
        output?
      </p>
      <div className="actions">
        <button className="outline" onClick={close}>
          Cancel
        </button>
        <button className="primary" onClick={confirmGoLive}>
          <Radio />
          Go live
        </button>
      </div>
    </dialog>,
    document.body,
  )
}
export function Actions() {
  const { state, live, conflict } = useRoom()
  if (!state) return null
  return (
    <>
      <GoLiveDialog />
      {state.user.publish && (
        <button
          aria-pressed={live}
          className={'primary live-mode ' + (live ? 'active' : '')}
          disabled={!!conflict}
          onClick={liveMode}
        >
          <Radio />
          {live ? 'Exit live' : 'Go live'}
        </button>
      )}
      {state.token && (
        <IconButton label="Copy OBS URL" onClick={() => void copy(outputURL())}>
          <Copy />
        </IconButton>
      )}
      {state.user.role !== 'viewer' && (
        <button
          className={'panic ' + (state.hidden ? 'hidden' : '')}
          onClick={() => void emergency()}
          disabled={state.hidden && !state.user.publish}
        >
          <EyeOff />
          {state.hidden ? (state.user.publish ? 'Restore output' : 'Hidden') : 'Hide all'}
        </button>
      )}
      <IconButton label="Workspace settings" onClick={() => update({ settings: true })}>
        <Settings2 />
      </IconButton>
    </>
  )
}
export function Conflict() {
  const conflict = useRoom((s) => s.conflict)
  if (!conflict) return null
  return (
    <div className="conflict" role="alert">
      {conflict}
      <button className="outline" onClick={() => download(get().project)}>
        Export my copy
      </button>
      <button className="outline" onClick={retry}>
        Retry
      </button>
      <button className="primary" onClick={() => void refresh(true)}>
        Reload shared draft
      </button>
    </div>
  )
}
function Rights({ value, change }: { value: Access; change: (a: Access) => void }) {
  return (
    <div className="rights">
      <select
        aria-label="Role"
        value={value.role}
        onChange={(e) => change({ ...value, role: e.target.value as Access['role'] })}
      >
        <option value="moderator">Moderator</option>
        <option value="viewer">Viewer</option>
      </select>
      {value.role === 'moderator' && (
        <>
          <label>
            <input
              type="checkbox"
              checked={value.publish}
              onChange={() => change({ ...value, publish: !value.publish })}
            />{' '}
            Publish
          </label>
          <label>
            <input
              type="checkbox"
              checked={value.upload}
              onChange={() => change({ ...value, upload: !value.upload })}
            />{' '}
            Upload
          </label>
        </>
      )}
    </div>
  )
}
function Person({ user, act }: { user: Member; act: (data: object) => void }) {
  const [rights, change] = useState<Access>(user)
  return (
    <div className="person">
      <strong>{user.name}</strong>
      <Rights value={rights} change={change} />
      <button className="outline" onClick={() => act({ ...rights, action: 'permissions', id: user.id })}>
        Apply
      </button>
      <IconButton
        className="danger"
        label={'Remove ' + user.name}
        onClick={() => act({ action: 'remove', id: user.id })}
      >
        <Trash2 />
      </IconButton>
    </div>
  )
}
export function Settings() {
  const s = useRoom((r) => r.state)!
  const [info, setInfo] = useState<Management>()
  const [rights, change] = useState<Access>({ role: 'moderator', publish: false, upload: true })
  const [link, setLink] = useState(''),
    [pair, setPair] = useState(false)
  const [err, warn] = useState('')
  const ref = useRef<HTMLDialogElement>(null)
  const close = () => update({ settings: false })
  const owner = s.user.role === 'owner'
  const pages = owner ? ['Output', 'Team', 'Media', 'Activity'] : ['Output', 'Activity']
  const [tab, show] = useState(pages[0])
  async function load() {
    try {
      setInfo(await api<Management>(base + '/manage'))
    } catch (e) {
      warn((e as Error).message)
    }
  }
  useEffect(() => {
    ref.current?.showModal()
    void load()
  }, [])
  useEffect(() => {
    if (link) ref.current?.querySelector('.pair-link')?.scrollIntoView({ block: 'nearest' })
  }, [link, tab])
  async function act(data: object) {
    warn('')
    try {
      const result = await api<{ key: string }>(base + '/manage', data)
      const mobile = 'action' in data && data.action === 'pair'
      setPair(mobile)
      setLink(result.key ? location.origin + (mobile ? '/pair#' : '/join#') + result.key : '')
      await load()
      if ('action' in data && data.action === 'rotate') await refresh()
    } catch (e) {
      warn((e as Error).message)
    }
  }
  return (
    <dialog className="settings" ref={ref} onCancel={close}>
      <div className="heading">
        <h2>Workspace settings</h2>
        <IconButton label="Close" onClick={close}>
          <X />
        </IconButton>
      </div>
      <p>
        {s.user.name} · {s.user.role}{' '}
        {s.expires ? '· Demo expires ' + new Date(s.expires).toLocaleTimeString() : ''}
      </p>
      <div className="segments">
        {pages.map((p) => (
          <button
            key={p}
            aria-pressed={p === tab}
            onClick={() => {
              show(p)
              void load()
            }}
          >
            {p}
          </button>
        ))}
      </div>
      {tab === 'Output' && (
        <>
          <h3>
            {s.hidden
              ? 'All overlays hidden'
              : s.published
                ? 'Published · ' + s.published.name
                : 'No scene published'}
          </h3>
          <p>
            Output version {s.publishedVersion} · Draft version {s.version}
          </p>
          {s.token && (
            <>
              <p>In OBS add a Browser Source at 1920 × 1080, 60 FPS. Keep this read-only URL private.</p>
              <div className="row">
                <button className="primary" onClick={() => void copy(outputURL())}>
                  <Copy />
                  Copy OBS URL
                </button>
                <a href={outputURL()} target="_blank" rel="noreferrer">
                  <ExternalLink size={15} />
                  Open output
                </a>
              </div>
              <button
                className="danger"
                onClick={() => {
                  if (confirm('Disconnect all renderers and replace the URL?')) void act({ action: 'rotate' })
                }}
              >
                Regenerate URL
              </button>
              <hr />
              <h3>Mobile controller</h3>
              <p>
                One-time pairing grants moderator controls for up to eight hours. The link expires in five
                minutes.
              </p>
              {location.hostname === '127.0.0.1' || location.hostname === 'localhost' ? (
                <p className="caution">
                  This address works on this computer only. Use an HTTPS host to connect another device.
                </p>
              ) : null}
              <button className="outline" onClick={() => void act({ action: 'pair' })}>
                <Smartphone />
                Pair phone
              </button>
            </>
          )}
        </>
      )}
      {tab === 'Team' && (
        <>
          {!s.expires && (
            <>
              <h3>Invite a teammate</h3>
              <Rights value={rights} change={change} />
              <button className="primary" onClick={() => void act({ ...rights, action: 'invite' })}>
                Create invite link
              </button>
            </>
          )}
          <h3>Workspace members</h3>
          {info?.members.map((m) =>
            m.role === 'owner' || s.expires ? (
              <div key={m.id} className="person">
                {m.name} · {m.role}
                {m.role !== 'owner' && (
                  <button onClick={() => void act({ action: 'remove', id: m.id })}>Remove</button>
                )}
              </div>
            ) : (
              <Person key={m.id} user={m} act={act} />
            ),
          )}
          {!!info?.pending.length && <h3>Pending invitations</h3>}
          {info?.pending.map((i) => (
            <div className="person" key={i.id}>
              {i.role} · {new Date(i.expires).toLocaleString()}
              <button onClick={() => void act({ action: 'cancel', id: i.id })}>Revoke</button>
            </div>
          ))}
        </>
      )}
      {link && ((pair && tab === 'Output') || (!pair && tab === 'Team')) && (
        <div className="pair-link">
          {pair && <QRCodeSVG value={link} size={156} marginSize={3} />}
          <input readOnly aria-label="Share link" value={link} onClick={(e) => e.currentTarget.select()} />
          <button className="outline" onClick={() => void copy(link)}>
            Copy link
          </button>
        </div>
      )}
      {tab === 'Activity' && (
        <>
          {!info?.log.length && <p>No activity yet.</p>}
          {info?.log.map((entry, i) => (
            <div key={i} className="person">
              <small>{new Date(entry.created).toLocaleString()}</small>
              <strong>{entry.name}</strong>
              {entry.action} {entry.target}
            </div>
          ))}
        </>
      )}
      {tab === 'Media' && (
        <>
          {!info?.assets.length && <p>No uploads yet.</p>}
          {info?.assets.map((a) => (
            <div className="person" key={a.id}>
              {a.name} · {(a.size / 1048576).toFixed(2)} MB
              <button
                className="danger"
                onClick={() => {
                  if (confirm('Permanently delete ' + a.name + '?'))
                    api(base + '/assets/' + a.id, undefined, 'DELETE')
                      .then(load)
                      .catch((e) => warn(e.message))
                }}
              >
                Delete
              </button>
            </div>
          ))}
        </>
      )}
      {err && (
        <p role="alert" className="danger">
          {err}
        </p>
      )}
      <hr />
      <a href="/demo">Start new demo</a>
    </dialog>
  )
}
