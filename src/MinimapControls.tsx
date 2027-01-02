import { drive, stopDriving } from './minimapMotion'
import { useEffect, useState } from 'react'
import { Copy, Eye, EyeOff, Gamepad2, MapPin, Plus, Smartphone, Trash2, X } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { Section } from './fields'
import { clamp, makeMinimap, uid, type MinimapLayer, type MinimapPinpoint } from './model'
import { parsePlusCodeOrMapLink } from './plusCode'
import { get, notify, patch, scene } from './store'
import { useRoom } from './remote'

function zoom(l: MinimapLayer, d: number) {
  patch(l.id, { zoom: clamp(l.zoom + d, 15.5, 19) }, 'zoom')
}

export function MinimapControls({ l }: { l: MinimapLayer }) {
  const token = useRoom((s) => s.state?.token)
  const [source, setSource] = useState<'dummy' | 'live'>('dummy')
  const [pinInput, setPinInput] = useState('')
  const [pinName, setPinName] = useState('')
  const [pinError, setPinError] = useState('')
  const [pinBusy, setPinBusy] = useState(false)
  const pinpoints = l.pinpoints ?? []
  const trackerUrl = token ? location.origin + '/tracker/' + token + '/' + l.id : ''

  async function addPinpoint() {
    if (pinBusy) return
    setPinBusy(true)
    setPinError('')
    try {
      const parsed = await parsePlusCodeOrMapLink(pinInput, l.lat, l.lng)
      if (!parsed) {
        setPinError('Paste a Google Maps Plus Code (e.g. 3JW9+XC Bandung or 6P593JW9+XC) or Google Maps link.')
        return
      }
      const item: MinimapPinpoint = {
        id: uid(),
        name: (pinName.trim() || parsed.label || `Pinpoint ${pinpoints.length + 1}`).slice(0, 80),
        lat: parsed.lat,
        lng: parsed.lng,
      }
      patch(l.id, {
        pinpoints: [...pinpoints, item],
        activePinpoint: item.id,
        destination: [item.lng, item.lat],
      })
      setPinInput('')
      setPinName('')
    } finally {
      setPinBusy(false)
    }
  }

  function togglePinpoint(pin: MinimapPinpoint) {
    const isActive = l.activePinpoint === pin.id && !!l.destination
    patch(l.id, {
      activePinpoint: isActive ? undefined : pin.id,
      destination: isActive ? null : [pin.lng, pin.lat],
    })
  }

  function removePinpoint(id: string) {
    const next = pinpoints.filter((p) => p.id !== id)
    const wasActive = l.activePinpoint === id
    patch(l.id, {
      pinpoints: next,
      ...(wasActive ? { activePinpoint: undefined, destination: null } : {}),
    })
  }
  async function copyTracker() {
    if (!trackerUrl) return
    try {
      await navigator.clipboard.writeText(trackerUrl)
      notify('Target phone GPS link copied')
    } catch {
      window.prompt('Copy target phone GPS link', trackerUrl)
    }
  }
  useEffect(
    () =>
      l.visible
        ? drive(
            l.id,
            () => {
              const item = scene().layers.find((item) => item.id === l.id)
              return !get().gesture &&
                get().selection.includes(l.id) &&
                item?.type === 'minimapHud' &&
                !item.locked
                ? item
                : undefined
            },
            (values, key) => patch(l.id, values, key),
          )
        : undefined,
    [l.id, l.visible],
  )
  function reset() {
    stopDriving(l.id)
    const { lat, lng, heading, speed, destination } = makeMinimap()
    patch(l.id, { lat, lng, heading, speed, destination })
  }
  const help = (
    <>
      <p>
        <strong>Dummy data (WASD):</strong> Select the minimap and press <strong>W / A / S / D</strong> (or
        arrow keys) to drive and steer the demo car. Shortcuts: <strong>V</strong> toggles 2D/3D,{' '}
        <strong>Q / E</strong> zooms, and <strong>B</strong> blurs location.
      </p>
      <p>
        <strong>Real-time GPS:</strong> Scan the QR code or open the target phone link to stream live GPS
        coordinates straight to this minimap.
      </p>
      <p>
        <strong>Pinpoints:</strong> Paste a Google Maps <strong>Plus Code</strong> (e.g.{' '}
        <code>3JW9+XC Bandung</code> or <code>6P593JW9+XC</code>) or a Google Maps link to save multiple
        destinations. Click a pinpoint to show its route on the map, or click again to hide it.
      </p>
      <p>
        <strong>Blur location:</strong> Blurs the map and hides the route &amp; destination while keeping
        speed visible.
      </p>
      <p>
        <strong>Auto 2D/3D:</strong> Uses 3D inside buildings or from 18 km/h. Outdoors, it returns to 2D
        after 1.5 seconds below 10 km/h.
      </p>
      <p>
        <strong>Lighting &amp; map:</strong> Clock uses daylight from 06:00 to 18:00 local time. Online map
        uses OpenFreeMap and OSRM with an offline fallback.
      </p>
    </>
  )
  return (
    <Section title="Minimap" info={help}>
      <button
        className="outline"
        aria-pressed={!!l.censored}
        style={l.censored ? { background: '#cc2020', color: '#fff' } : undefined}
        onClick={() => patch(l.id, { censored: !l.censored })}
      >
        {l.censored ? <EyeOff size={14} /> : <Eye size={14} />}
        {l.censored ? 'Location blurred' : 'Blur location'}
      </button>
      <div role="tablist" aria-label="Location source" className="segments">
        <button
          role="tab"
          aria-selected={source === 'dummy'}
          aria-pressed={source === 'dummy'}
          onClick={() => setSource('dummy')}
        >
          <Gamepad2 size={14} />
          Dummy data
        </button>
        <button
          role="tab"
          aria-selected={source === 'live'}
          aria-pressed={source === 'live'}
          onClick={() => setSource('live')}
        >
          <Smartphone size={14} />
          Real-time GPS
        </button>
      </div>
      {source === 'dummy' ? (
        <div className="demo-limit" style={{ margin: 0, padding: 10, gap: 8 }}>
          <small style={{ color: 'var(--muted)' }}>
            Drive with <strong>W A S D</strong> · {l.lat.toFixed(4)}, {l.lng.toFixed(4)}
          </small>
          <button className="outline" onClick={reset}>
            Reset demo route
          </button>
        </div>
      ) : (
        <div className="demo-limit" style={{ margin: 0, padding: 10, gap: 8 }}>
          {trackerUrl ? (
            <>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'center',
                  padding: 8,
                  background: '#fff',
                  borderRadius: 10,
                }}
              >
                <QRCodeSVG value={trackerUrl} size={144} marginSize={2} />
              </div>
              <input
                readOnly
                aria-label="Target phone link"
                value={trackerUrl}
                onClick={(e) => e.currentTarget.select()}
              />
              <button
                className="primary"
                style={{ marginLeft: 0 }}
                type="button"
                onClick={() => void copyTracker()}
              >
                <Copy size={14} />
                Copy link
              </button>
            </>
          ) : (
            <small style={{ color: 'var(--muted)' }}>Open in Broadcast studio for live GPS link.</small>
          )}
        </div>
      )}
      <div className="demo-limit" style={{ margin: 0, padding: 10, gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <small style={{ fontWeight: 600 }}>Pinpoints</small>
          {l.destination && (
            <button
              type="button"
              className="outline"
              style={{ height: 24, padding: '0 8px', fontSize: 11 }}
              onClick={() => patch(l.id, { activePinpoint: undefined, destination: null })}
            >
              <X size={12} />
              Clear active
            </button>
          )}
        </div>
        <input
          aria-label="Pinpoint name"
          placeholder="Label (optional)"
          maxLength={80}
          value={pinName}
          onChange={(e) => setPinName(e.target.value)}
        />
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            aria-label="Google Maps Plus Code or link"
            placeholder="Plus Code (e.g. 3JW9+XC Bandung) or Maps link"
            value={pinInput}
            onChange={(e) => {
              setPinInput(e.target.value)
              if (pinError) setPinError('')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void addPinpoint()
              }
            }}
          />
          <button
            type="button"
            className="outline"
            aria-label="Add pinpoint"
            disabled={pinBusy}
            style={{ flex: 'none', padding: '0 10px' }}
            onClick={() => void addPinpoint()}
          >
            <Plus size={14} />
          </button>
        </div>
        {pinError && <small style={{ color: '#ff8a8a' }}>{pinError}</small>}
        {pinpoints.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, width: '100%' }}>
            {pinpoints.map((pin) => {
              const active = l.activePinpoint === pin.id && !!l.destination
              return (
                <div
                  key={pin.id}
                  style={{ display: 'flex', gap: 4, alignItems: 'center', minWidth: 0, width: '100%' }}
                >
                  <button
                    type="button"
                    className="outline"
                    title={pin.name}
                    aria-pressed={active}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      justifyContent: 'flex-start',
                      overflow: 'hidden',
                      ...(active ? { background: '#cc2020', color: '#fff' } : {}),
                    }}
                    onClick={() => togglePinpoint(pin)}
                  >
                    <MapPin size={13} style={{ flex: 'none' }} />
                    <span
                      style={{
                        flex: 1,
                        minWidth: 0,
                        textAlign: 'left',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {pin.name}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="icon"
                    style={{ flex: 'none' }}
                    aria-label={'Remove ' + pin.name}
                    onClick={() => removePinpoint(pin.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>
      <button
        className="outline"
        aria-pressed={l.mode === 'auto'}
        style={l.mode === 'auto' ? { background: '#cc2020', color: '#fff' } : undefined}
        onClick={() => patch(l.id, { mode: 'auto' })}
      >
        Auto
      </button>
      <div className="pair">
        {(['2d', '3d'] as const).map((mode) => (
          <button
            key={mode}
            className="outline"
            aria-pressed={l.mode === mode}
            style={l.mode === mode ? { background: '#cc2020', color: '#fff' } : undefined}
            onClick={() => patch(l.id, { mode })}
          >
            {mode.toUpperCase()}
          </button>
        ))}
      </div>
      <div className="pair">
        <button className="outline" aria-label="Minimap zoom out" onClick={() => zoom(l, -0.5)}>
          −
        </button>
        <button className="outline" aria-label="Minimap zoom in" onClick={() => zoom(l, 0.5)}>
          +
        </button>
      </div>
      <div className="field-group" role="group" aria-label="Minimap lighting">
        <span className="field-label">Lighting</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
          {(['auto', 'day', 'night'] as const).map((lighting) => {
            const selected = (l.lighting ?? 'auto') === lighting
            return (
              <button
                key={lighting}
                className="outline"
                aria-pressed={selected}
                style={selected ? { background: '#cc2020', color: '#fff' } : undefined}
                onClick={() => patch(l.id, { lighting })}
              >
                {{ auto: 'Clock', day: 'Day', night: 'Night' }[lighting]}
              </button>
            )
          })}
        </div>
      </div>
      <label>
        <input
          type="checkbox"
          checked={!!l.online}
          onChange={(e) => patch(l.id, { online: e.target.checked })}
        />{' '}
        Original online map
      </label>
    </Section>
  )
}
