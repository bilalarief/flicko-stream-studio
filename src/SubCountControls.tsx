import { useState } from 'react'
import { Gamepad2, Plus, Radio, RefreshCw } from 'lucide-react'
import { NumberBox, Section } from './fields'
import { anchoredSize } from './geometry'
import {
  objectivePresets,
  subCountDimensions,
  subCountSizes,
  subCountTones,
  type SubCountLayer,
} from './model'
import { notify, patch } from './store'

export function SubCountControls({ l }: { l: SubCountLayer }) {
  const [fetching, setFetching] = useState(false)
  const [error, setError] = useState('')

  function applyStyle(
    next: Partial<Pick<SubCountLayer, 'preset' | 'tone' | 'size'>>,
  ) {
    const preset = next.preset ?? l.preset
    const tone = next.tone ?? l.tone
    const size = next.size ?? l.size
    const prevBase = subCountDimensions(l.preset, l.tone, l.size)
    const nextBase = subCountDimensions(preset, tone, size)
    const { x, y, w, h } = anchoredSize(
      l,
      (l.w * nextBase.w) / prevBase.w,
      (l.h * nextBase.h) / prevBase.h,
      false,
    )
    patch(l.id, { preset, tone, size, x, y, w, h })
  }

  async function fetchChannel() {
    const q = l.channel.trim()
    if (!q) {
      setError('Enter a YouTube @handle or channel URL.')
      return
    }
    setFetching(true)
    setError('')
    try {
      const res = await fetch('/api/youtube-subs?q=' + encodeURIComponent(q))
      const data = (await res.json()) as {
        error?: string
        name?: string | null
        avatar?: string | null
        count?: number | null
      }
      if (!res.ok) {
        setError(data.error || 'Could not load YouTube channel.')
        return
      }
      const updates: Partial<SubCountLayer> = { mode: 'live', gain: 0 }
      if (data.avatar) updates.avatar = data.avatar
      if (typeof data.count === 'number') updates.count = data.count
      patch(l.id, updates)
      notify(data.name ? `Synced ${data.name}` : 'Channel synced')
    } catch {
      setError('Network error while fetching channel.')
    } finally {
      setFetching(false)
    }
  }

  const help = (
    <>
      <p>
        <strong>Style groups:</strong> Switch between <strong>Calm</strong> (low-contrast IRL palette that
        stays out of the way) and <strong>Bold</strong> (Balun / Wayang high-contrast frames) across{' '}
        <strong>Pasar</strong>, <strong>Pita</strong>, and <strong>Tenun</strong>.
      </p>
      <p>
        <strong>Sizes:</strong> <strong>Standard</strong> stacks the subscriber total and session gain.{' '}
        <strong>Compact</strong> places them on a single slim line.
      </p>
      <p>
        <strong>Dummy data vs. Live YouTube:</strong> Use Dummy data to preview and test live ticks, or switch
        to Live YouTube and paste a channel <code>@handle</code> or URL to pull the dynamic channel logo and
        subscriber count.
      </p>
    </>
  )

  return (
    <Section title="Live Sub Count" info={help}>
      <div className="field-group">
        <span className="field-label">Style group</span>
        <div role="group" aria-label="Style group" className="segments">
          {subCountTones.map((tone) => (
            <button
              key={tone}
              type="button"
              aria-pressed={l.tone === tone}
              onClick={() => applyStyle({ tone })}
            >
              {tone === 'calm' ? 'Calm' : 'Bold'}
            </button>
          ))}
        </div>
      </div>

      <div className="field-group">
        <span className="field-label">Preset</span>
        <div className="objective-styles" role="group" aria-label="Sub count preset">
          {objectivePresets.map((preset) => (
            <button
              key={preset}
              type="button"
              data-style={preset}
              aria-pressed={l.preset === preset}
              onClick={() => applyStyle({ preset })}
            >
              <i />
              {preset}
            </button>
          ))}
        </div>
      </div>

      <div className="field-group">
        <span className="field-label">Layout size</span>
        <div role="group" aria-label="Layout size" className="segments">
          {subCountSizes.map((size) => (
            <button
              key={size}
              type="button"
              aria-pressed={l.size === size}
              onClick={() => applyStyle({ size })}
            >
              {size === 'standard' ? 'Standard' : 'Compact'}
            </button>
          ))}
        </div>
      </div>

      <div className="field-group">
        <span className="field-label">Data source</span>
        <div role="tablist" aria-label="Subscriber data source" className="segments">
          <button
            type="button"
            role="tab"
            aria-selected={l.mode === 'dummy'}
            aria-pressed={l.mode === 'dummy'}
            onClick={() => patch(l.id, { mode: 'dummy' })}
          >
            <Gamepad2 size={14} />
            Dummy data
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={l.mode === 'live'}
            aria-pressed={l.mode === 'live'}
            onClick={() => patch(l.id, { mode: 'live' })}
          >
            <Radio size={14} />
            Live YouTube
          </button>
        </div>
      </div>

      {l.mode === 'dummy' ? (
        <div className="demo-limit" style={{ margin: 0, padding: 10, gap: 8 }}>
          <NumberBox
            label="Subscribers"
            prefix="Subs"
            min={0}
            max={9999999999}
            step={1}
            value={l.count}
            change={(count) => patch(l.id, { count: Math.round(count) }, 'sub-count')}
          />
          <NumberBox
            label="Session gain"
            prefix="Gain"
            min={-999999999}
            max={999999999}
            step={1}
            value={l.gain}
            change={(gain) => patch(l.id, { gain: Math.round(gain) }, 'sub-gain')}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={!!l.simulate}
              onChange={(e) => patch(l.id, { simulate: e.target.checked })}
            />
            Simulate live ticks
          </label>
          <button
            type="button"
            className="outline"
            onClick={() => patch(l.id, { count: l.count + 10, gain: l.gain + 10 })}
          >
            <Plus size={14} />
            Test +10 subs
          </button>
        </div>
      ) : (
        <div className="demo-limit" style={{ margin: 0, padding: 10, gap: 8 }}>
          <input
            aria-label="YouTube channel handle or URL"
            placeholder="@IShowSpeed or youtube.com/@..."
            maxLength={200}
            value={l.channel}
            onChange={(e) => patch(l.id, { channel: e.target.value }, 'sub-channel')}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void fetchChannel()
            }}
          />
          <button type="button" className="outline" disabled={fetching} onClick={() => void fetchChannel()}>
            <RefreshCw size={14} className={fetching ? 'spin' : undefined} />
            {fetching ? 'Fetching…' : 'Sync & reset gain (+0)'}
          </button>
          {error && <small style={{ color: '#ff8a8a' }}>{error}</small>}
        </div>
      )}
    </Section>
  )
}
