import { useEffect, useRef, useState } from 'react'
import { modal, mediaDialog, type Options } from './mediaDialog'
import {
  Link2,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  RotateCcw,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { type MediaLayer, clamp } from './model'
import { command, detect, makeMedia, playhead, defaultFullPage } from './media'
import { insert, patch } from './store'
import { api, base, room, useRoom, workspaceId } from './remote'
import { usePlayback } from './MediaView'
import { Color, NumberBox, Section } from './fields'
import { IconButton } from './ui'
import type { Management } from './protocol'

export function MediaDialog() {
  const options = modal((s) => s.options)
  return options ? <MediaForm options={options} /> : null
}
function MediaForm({ options }: { options: Options }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [tab, choose] = useState(options.tab)
  const [url, edit] = useState(options.replace?.source.startsWith('https:') ? options.replace.source : '')
  const [browser, setBrowser] = useState(options.replace?.browser ?? false)
  const [fullPage, setFullPage] = useState<boolean | undefined>(options.replace?.fullPage)
  const [error, warn] = useState('')
  const [assets, setAssets] = useState<Management['assets']>([])
  const [placement, place] = useState('Center')
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  useEffect(() => {
    if (tab === 'library')
      api<Management>(base + '/manage')
        .then((d) => setAssets(d.assets))
        .catch((e) => warn(e.message))
  }, [tab])
  function add(source: string, name?: string) {
    try {
      if (tab === 'link') {
        if (!/^https:\/\//i.test(source) || !detect(source)) throw Error('Use a public HTTPS URL.')
        source = new URL(source).href
        if (source.length > 2048) throw Error('URL exceeds 2048 characters.')
      }
      const m = makeMedia(source, name, tab === 'link' && browser)
      if (tab === 'link' && detect(source, m.browser)?.provider === 'browser') m.fullPage = fullPage ?? true
      if (options.replace) {
        const item = options.replace
        patch(item.id, {
          source,
          browser: m.browser,
          fullPage: m.fullPage,
          reload: item.reload + 1,
          position: 0,
          playing: m.playing,
          autoplay: m.autoplay,
          at: m.at,
        })
      } else {
        if (placement === 'Full canvas') Object.assign(m, { x: 0, y: 0, w: 1920, h: 1080 })
        if (placement === 'Top right') Object.assign(m, { x: 1320, y: 60, w: 540, h: 304 })
        if (placement === 'Lower left') Object.assign(m, { x: 60, y: 716, w: 540, h: 304 })
        insert([m])
      }
      mediaDialog()
    } catch (e) {
      warn((e as Error).message)
    }
  }
  const address = url.trim().replace(/^(?![a-z][a-z0-9+.-]*:)(?=[^/]+\.)/i, 'https://')
  const info = detect(address, browser)
  return (
    <dialog
      ref={ref}
      className="media-form"
      onCancel={() => mediaDialog()}
    >
      <div className="heading">
        <h2>{options.replace ? 'Replace media' : 'Add media'}</h2>
        <IconButton label="Close" onClick={() => mediaDialog()}>
          <X />
        </IconButton>
      </div>
      <div className="segments">
        <button aria-pressed={tab === 'file'} onClick={() => choose('file')}>
          <Upload />
          Upload
        </button>
        <button aria-pressed={tab === 'link'} onClick={() => choose('link')}>
          <Link2 />
          Link
        </button>
        {workspaceId && (
          <button aria-pressed={tab === 'library'} onClick={() => choose('library')}>
            Library
          </button>
        )}
      </div>
      {!options.replace && (
        <label className="setting">
          Placement
          <select aria-label="Placement" value={placement} onChange={(e) => place(e.target.value)}>
            {['Center', 'Full canvas', 'Top right', 'Lower left'].map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
      )}
      {tab === 'file' ? (
        <div className="demo-limit">
          <strong>Image &amp; video uploads are unavailable in this demo</strong>
          <p>
            Direct file uploads are disabled here because of limited server host storage. Use the{' '}
            <strong>Link</strong> tab instead to embed YouTube videos, YouTube Shorts, Instagram Reels, or
            TikTok links with autoplay.
          </p>
          <button className="primary" type="button" onClick={() => choose('link')}>
            <Link2 />
            Use a video link instead
          </button>
        </div>
      ) : tab === 'link' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            add(address)
          }}
        >
          <input
            autoFocus
            type="text"
            aria-label="Media URL"
            placeholder="Paste a YouTube, Shorts, IG Reels, or TikTok link…"
            value={url}
            maxLength={2048}
            onChange={(e) => {
              edit(e.target.value)
              warn('')
            }}
          />
          {(!info || info.provider === 'browser') && (
            <label>
              <input type="checkbox" checked={browser} onChange={(e) => setBrowser(e.target.checked)} /> Open
              as browser source
            </label>
          )}
          {info?.provider === 'browser' && (
            <label>
              <input
                type="checkbox"
                checked={fullPage ?? true}
                onChange={(e) => setFullPage(e.target.checked)}
              />{' '}
              Render full page in Chrome
            </label>
          )}
          <p>
            {info?.provider === 'youtube'
              ? /\/shorts\//i.test(address)
                ? 'YouTube Shorts detected · autoplays on add and when scene activates.'
                : 'YouTube video detected · autoplays on add and when scene activates.'
              : info?.provider === 'instagram'
                ? 'Instagram Reels detected · autoplays on add.'
                : info?.provider === 'tiktok'
                  ? 'TikTok video detected · autoplays on add and when scene activates.'
                  : info?.provider === 'browser'
                    ? (fullPage ?? true)
                      ? 'Live page visuals from the server. No audio.'
                      : 'Embedded widget. Some sites block framing.'
                    : info
                      ? 'Detected ' + info.provider
                      : 'Supports YouTube video, YouTube Shorts, Instagram Reels, and TikTok links with autoplay.'}
          </p>
          <button className="primary" type="submit">
            {options.replace ? 'Replace' : 'Add link'}
          </button>
        </form>
      ) : (
        <div className="library">
          {assets.length === 0 && <p>No uploads yet.</p>}
          {assets.map((a) => (
            <button key={a.id} onClick={() => add('asset:' + a.id + ':' + a.mime.split('/')[0], a.name)}>
              {a.name} · {a.width} × {a.height}
            </button>
          ))}
        </div>
      )}
      {error && (
        <p className="danger" role="alert">
          {error}
        </p>
      )}
    </dialog>
  )
}
export function Transport({ l }: { l: MediaLayer }) {
  const provider = detect(l.source, l.browser)!.provider
  const native = provider === 'video'
  const remote = useRoom((s) => s.playback[l.id])
  const local = usePlayback((s) => s[l.id])
  const status = useRoom((s) => s.live && !!s.outputs) ? remote || local : local
  const duration = status?.duration || 0
  const change = (props: Partial<MediaLayer>) => {
    const t = playhead(l)
    const position = duration ? (l.loop ? t % duration : Math.min(t, duration)) : t
    patch(l.id, command(l, { position, ...props }))
  }
  const playing = l.playing && !(duration && !l.loop && playhead(l) >= duration)
  const err = remote?.error || local?.error
  return (
    <>
      {err && (
        <p className="danger" role="alert">
          {remote?.error ? 'Output • ' : ''}
          {err}
        </p>
      )}
      {room().outputs > 0 && remote && !remote.error && (
        <small>
          Output · {remote.playing ? 'Playing' : 'Loaded'}
          {remote.duration ? ' · ' + Math.floor(remote.time) + ' / ' + Math.ceil(remote.duration) + ' s' : ''}
        </small>
      )}
      {(native || provider === 'youtube' || provider === 'tiktok') && (
        <>
          <div className="transport">
            <IconButton
              label={playing ? 'Pause' : 'Play'}
              onClick={() =>
                change({
                  playing: !playing,
                  ...(!playing && duration && playhead(l) >= duration ? { position: 0 } : {}),
                })
              }
            >
              {playing ? <Pause /> : <Play />}
            </IconButton>
            <IconButton label="Restart" onClick={() => change({ playing: true, position: 0 })}>
              <RotateCcw />
            </IconButton>
            <IconButton label={l.muted ? 'Unmute' : 'Mute'} onClick={() => patch(l.id, { muted: !l.muted })}>
              {l.muted ? <VolumeX /> : <Volume2 />}
            </IconButton>
            <IconButton label="Loop" aria-pressed={l.loop} onClick={() => patch(l.id, { loop: !l.loop })}>
              <Repeat />
            </IconButton>
          </div>
          {native && duration > 0 ? (
            <label className="setting">
              Seek
              <input
                type="range"
                aria-label="Seek"
                max={duration}
                step={0.1}
                value={clamp(status?.time ?? 0, 0, duration)}
                onChange={(e) => change({ position: +e.target.value })}
              />
            </label>
          ) : (
            <NumberBox
              label="Seek seconds"
              prefix="Seek"
              value={l.position}
              min={0}
              max={864000}
              suffix="s"
              change={(position) => change({ position })}
            />
          )}
          {provider !== 'tiktok' && (
            <label className="setting">
              Volume
              <input
                type="range"
                aria-label="Volume"
                value={l.volume}
                onChange={(e) => patch(l.id, { volume: +e.target.value }, 'volume')}
              />
            </label>
          )}
          {native && (
            <label className="setting">
              Speed
              <select aria-label="Speed" value={l.rate} onChange={(e) => change({ rate: +e.target.value })}>
                {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((r) => (
                  <option key={r} value={r}>
                    {r}×
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            <input
              type="checkbox"
              checked={l.autoplay}
              onChange={() => patch(l.id, { autoplay: !l.autoplay })}
            />{' '}
            Autoplay on first publish
          </label>
          <label>
            <input
              type="checkbox"
              checked={l.hideEnded}
              onChange={() => patch(l.id, { hideEnded: !l.hideEnded })}
            />{' '}
            Hide when finished
          </label>
        </>
      )}
    </>
  )
}
export function MediaProperties({ l }: { l: MediaLayer }) {
  const info = detect(l.source, l.browser)!
  const external = l.source.startsWith('https:')
  const help = ['x', 'instagram'].includes(info.provider) ? (
    <p>Post embeds are controlled by the provider. Verify the preview before going live.</p>
  ) : undefined
  return (
    <>
      <Section title="Media" info={help}>
        <small className="url">{external ? l.source : l.name}</small>
        <div className="row">
          <button
            className="outline"
            onClick={() => mediaDialog({ tab: external ? 'link' : 'file', replace: l })}
          >
            Replace
          </button>
          <button className="outline" onClick={() => patch(l.id, { reload: l.reload + 1 })}>
            <RefreshCw />
            Reload
          </button>
        </div>
        {info.provider === 'browser' ? (
          <label>
            <input
              type="checkbox"
              checked={l.fullPage ?? defaultFullPage(l.source, l.browser)}
              onChange={(e) => patch(l.id, { fullPage: e.target.checked })}
            />{' '}
            Render full page in Chrome
          </label>
        ) : (
          <Transport l={l} />
        )}
        {['image', 'video'].includes(info.provider) && (
          <select
            aria-label="Fit mode"
            value={l.fit}
            onChange={(e) => patch(l.id, { fit: e.target.value as MediaLayer['fit'] })}
          >
            <option value="contain">Contain</option>
            <option value="cover">Cover</option>
            <option value="fill">Stretch</option>
          </select>
        )}
        <div className="row">
          {(['flipX', 'flipY'] as const).map((k, i) => (
            <button
              className="outline"
              aria-pressed={l[k]}
              key={k}
              onClick={() => patch(l.id, { [k]: !l[k] })}
            >
              {i ? 'Flip vertical' : 'Flip horizontal'}
            </button>
          ))}
        </div>
        <label>
          <input
            type="checkbox"
            checked={l.background}
            onChange={() => patch(l.id, { background: !l.background })}
          />{' '}
          Black background
        </label>
      </Section>
      <Section title="Crop & border">
        {(['left', 'right', 'top', 'bottom'] as const).map((k) => (
          <NumberBox
            key={k}
            label={'Crop ' + k}
            prefix={'Crop ' + k}
            suffix="%"
            min={0}
            max={49}
            value={l.crop[k]}
            change={(v) => patch(l.id, { crop: { ...l.crop, [k]: v } }, 'crop' + k)}
          />
        ))}
        <NumberBox
          label="Radius"
          prefix="Radius"
          min={0}
          max={10000}
          value={l.radius}
          change={(radius) => patch(l.id, { radius }, 'radius')}
        />
        <Color label="Border" value={l.stroke} change={(stroke) => patch(l.id, { stroke }, 'stroke')} />
        <NumberBox
          label="Thickness"
          prefix="Thickness"
          min={0}
          max={500}
          value={l.thickness}
          change={(thickness) => patch(l.id, { thickness }, 'thickness')}
        />
      </Section>
    </>
  )
}
