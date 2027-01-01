import { useEffect, useRef, useState } from 'react'
import { Compass, Gauge, MapPin, Navigation, Radio, Square } from 'lucide-react'
import './editor.css'
import './broadcast.css'
import { sendTrackerLocation, supabaseEnabled } from './supabaseBackend'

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
  const watchId = useRef<number | null>(null)
  const lastPost = useRef(0)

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
            }).then((r) => {
              if (!r.ok) throw new Error('Failed to send location (' + r.status + ')')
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
