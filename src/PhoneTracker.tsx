import { useEffect, useRef, useState } from 'react'
import { Compass, Gauge, MapPin, Navigation, Plus, Radio, Square, Trash2, X } from 'lucide-react'
import './editor.css'
import './broadcast.css'
import { uid, type MinimapPinpoint } from './model'
import { parsePlusCodeOrMapLink } from './plusCode'
import {
  getTrackerMinimap,
  sendTrackerLocation,
  supabaseEnabled,
  updateTrackerPinpoints,
} from './supabaseBackend'

export function PhoneTracker({ token, layerId }: { token: string; layerId: string }) {
  const [sharing, setSharing] = useState(false)
  const [error, setError] = useState('')
  const [coords, setCoords] = useState<{
    lat: number
    lng: number
    heading: number | null
    speed: number | null
    accuracy: number
  } | null>(null)
  const [sentAt, setSentAt] = useState<number>(0)
  const [pinpoints, setPinpoints] = useState<MinimapPinpoint[]>([])
  const [activePinpoint, setActivePinpoint] = useState<string | undefined>(undefined)
  const [hasDestination, setHasDestination] = useState(false)
  const [pinName, setPinName] = useState('')
  const [pinInput, setPinInput] = useState('')
  const [pinError, setPinError] = useState('')
  const [pinBusy, setPinBusy] = useState(false)
  const refPos = useRef<{ lat: number; lng: number }>({ lat: -6.9025, lng: 107.6186 })
  const watchId = useRef<number | null>(null)
  const lastPost = useRef(0)

  useEffect(() => {
    let alive = true
    async function load() {
      try {
        const layer = supabaseEnabled
          ? await getTrackerMinimap(token, layerId)
          : await fetch('/api/tracker/' + encodeURIComponent(token) + '/' + encodeURIComponent(layerId), {
              credentials: 'omit',
            }).then((r) => (r.ok ? r.json() : null))
        if (!alive || !layer) return
        setPinpoints(layer.pinpoints ?? [])
        setActivePinpoint(layer.activePinpoint)
        setHasDestination(!!layer.destination)
        if (typeof layer.lat === 'number' && typeof layer.lng === 'number') {
          refPos.current = { lat: layer.lat, lng: layer.lng }
        }
      } catch {
        // Ignore initial load error; user can still share GPS or add pinpoints.
      }
    }
    void load()
    return () => {
      alive = false
    }
  }, [token, layerId])

  async function savePinpoints(
    nextList: MinimapPinpoint[],
    nextActive: string | undefined,
    nextDest: [number, number] | null,
  ) {
    setPinpoints(nextList)
    setActivePinpoint(nextActive)
    setHasDestination(!!nextDest)
    try {
      if (supabaseEnabled) {
        await updateTrackerPinpoints(token, layerId, {
          pinpoints: nextList,
          activePinpoint: nextActive,
          destination: nextDest,
        })
      } else {
        const r = await fetch(
          '/api/tracker/' + encodeURIComponent(token) + '/' + encodeURIComponent(layerId) + '/pinpoints',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Layercast': '1' },
            body: JSON.stringify({
              pinpoints: nextList,
              activePinpoint: nextActive,
              destination: nextDest,
            }),
            credentials: 'omit',
          },
        )
        if (!r.ok) {
          const data = (await r.json().catch(() => ({}))) as { error?: string }
          throw new Error(data.error || 'Failed to update pinpoint (' + r.status + ')')
        }
      }
      setSentAt(Date.now())
      setPinError('')
    } catch (e) {
      setPinError(e instanceof Error ? e.message : 'Unable to save pinpoint')
    }
  }

  async function addPinpoint() {
    if (pinBusy) return
    setPinBusy(true)
    setPinError('')
    try {
      const refLat = coords?.lat ?? refPos.current.lat
      const refLng = coords?.lng ?? refPos.current.lng
      const parsed = await parsePlusCodeOrMapLink(pinInput, refLat, refLng)
      if (!parsed) {
        setPinError('Paste a Google Maps Plus Code (e.g. 3JW9+XC Bandung) or Google Maps link.')
        return
      }
      const item: MinimapPinpoint = {
        id: uid(),
        name: (pinName.trim() || parsed.label || `Pinpoint ${pinpoints.length + 1}`).slice(0, 80),
        lat: parsed.lat,
        lng: parsed.lng,
      }
      await savePinpoints([...pinpoints, item], item.id, [item.lng, item.lat])
      setPinInput('')
      setPinName('')
    } finally {
      setPinBusy(false)
    }
  }

  function togglePinpoint(pin: MinimapPinpoint) {
    const isActive = activePinpoint === pin.id && hasDestination
    void savePinpoints(
      pinpoints,
      isActive ? undefined : pin.id,
      isActive ? null : [pin.lng, pin.lat],
    )
  }

  function removePinpoint(id: string) {
    const next = pinpoints.filter((p) => p.id !== id)
    const wasActive = activePinpoint === id
    void savePinpoints(
      next,
      wasActive ? undefined : activePinpoint,
      wasActive
        ? null
        : hasDestination && activePinpoint
          ? (() => {
              const cur = next.find((p) => p.id === activePinpoint)
              return cur ? [cur.lng, cur.lat] : null
            })()
          : null,
    )
  }

  function stop() {
    if (watchId.current !== null) {
      navigator.geolocation.clearWatch(watchId.current)
      watchId.current = null
    }
    setSharing(false)
  }

  function start() {
    if (!('geolocation' in navigator)) {
      setError('Geolocation is not supported on this device or browser.')
      return
    }
    setError('')
    setSharing(true)
    watchId.current = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude: lat, longitude: lng, heading, speed, accuracy } = pos.coords
        refPos.current = { lat, lng }
        setCoords({
          lat,
          lng,
          heading: Number.isFinite(heading) ? heading : null,
          speed: Number.isFinite(speed) ? speed : null,
          accuracy,
        })
        const now = Date.now()
        if (now - lastPost.current < 500) return
        lastPost.current = now
        const payload = {
          lat,
          lng,
          heading: typeof heading === 'number' && Number.isFinite(heading) ? heading : undefined,
          speed: typeof speed === 'number' && Number.isFinite(speed) ? Math.max(0, speed) : undefined,
        }
        const send = supabaseEnabled
          ? sendTrackerLocation(token, layerId, payload)
          : fetch('/api/tracker/' + encodeURIComponent(token) + '/' + encodeURIComponent(layerId), {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-Layercast': '1' },
              body: JSON.stringify(payload),
              credentials: 'omit',
            }).then(async (r) => {
              if (!r.ok) {
                const data = (await r.json().catch(() => ({}))) as { error?: string }
                throw new Error(data.error || 'Failed to send location (' + r.status + ')')
              }
            })
        void send
          .then(() => {
            setSentAt(Date.now())
            setError('')
          })
          .catch((e) => setError(e instanceof Error ? e.message : 'Unable to send location'))
      },
      (err) => {
        setError(err.message || 'Location permission denied.')
        stop()
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 },
    )
  }

  useEffect(() => stop, [])

  return (
    <main className="tracker-shell">
      <div className="tracker-card">
        <div className="tracker-top">
          <div className="brand">
            <img alt="" src="/mark.svg" />
            Flicko
          </div>
          <span className={'tracker-pill' + (sharing ? ' live' : '')}>
            <b />
            {sharing ? 'Live GPS' : 'Standby'}
          </span>
        </div>
        <div className="tracker-intro">
          <h1>Minimap Phone GPS</h1>
          <p>
            Stream this phone&apos;s exact location to the Minimap HUD in real time. Keep this screen open
            while streaming.
          </p>
        </div>
        {sharing ? (
          <button className="tracker-cta stop" onClick={stop}>
            <Square size={16} />
            Stop sharing location
          </button>
        ) : (
          <button className="tracker-cta start" onClick={start}>
            <Navigation size={16} />
            Start sharing GPS
          </button>
        )}
        <div className="tracker-grid">
          <div className="tracker-stat wide">
            <span>
              <MapPin size={13} />
              Coordinates
            </span>
            <strong>{coords ? `${coords.lat.toFixed(6)}, ${coords.lng.toFixed(6)}` : 'Waiting for GPS…'}</strong>
          </div>
          <div className="tracker-stat">
            <span>
              <Gauge size={13} />
              Speed
            </span>
            <strong>{coords?.speed != null ? Math.round(coords.speed * 3.6) + ' km/h' : '0 km/h'}</strong>
          </div>
          <div className="tracker-stat">
            <span>
              <Compass size={13} />
              Accuracy
            </span>
            <strong>{coords ? '±' + Math.round(coords.accuracy) + ' m' : '—'}</strong>
          </div>
        </div>

        <div className="tracker-stat wide" style={{ gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span>
              <MapPin size={13} />
              Pinpoints (Plus Code or Maps link)
            </span>
            {hasDestination && (
              <button
                type="button"
                className="outline"
                style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                onClick={() => void savePinpoints(pinpoints, undefined, null)}
              >
                <X size={12} />
                Clear active
              </button>
            )}
          </div>
          <input
            aria-label="Pinpoint label"
            placeholder="Label (optional)"
            maxLength={80}
            value={pinName}
            onChange={(e) => setPinName(e.target.value)}
          />
          <div style={{ display: 'flex', gap: 6 }}>
            <input
              aria-label="Google Maps Plus Code or link"
              placeholder="e.g. 3JW9+XC Bandung or Maps link"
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
              style={{ flex: 'none', padding: '0 12px' }}
              onClick={() => void addPinpoint()}
            >
              <Plus size={14} />
            </button>
          </div>
          {pinError && <small style={{ color: '#ff8a8a' }}>{pinError}</small>}
          {pinpoints.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, width: '100%' }}>
              {pinpoints.map((pin) => {
                const active = activePinpoint === pin.id && hasDestination
                return (
                  <div
                    key={pin.id}
                    style={{ display: 'flex', gap: 6, alignItems: 'center', minWidth: 0, width: '100%' }}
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
                      <Trash2 size={14} />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="tracker-foot">
          <Radio size={13} />
          <span>{sentAt > 0 ? 'Last synced ' + new Date(sentAt).toLocaleTimeString() : 'Not synced yet'}</span>
        </div>
        {error && (
          <p className="tracker-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </main>
  )
}
