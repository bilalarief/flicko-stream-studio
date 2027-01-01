// Minimal Open Location Code (Google Maps Plus Code) encoder, decoder & short-code recovery.
const ALPHABET = '23456789CFGHJMPQRVWX'
const BASE = 20
const SEPARATOR = '+'
const SEPARATOR_POS = 8
const PAIR_RES = [20, 1, 0.05, 0.0025, 0.000125]

function isValidCodeChars(s: string) {
  for (let i = 0; i < s.length; i++) {
    if (ALPHABET.indexOf(s[i]) === -1) return false
  }
  return true
}

export function encodePlusCode(lat: number, lng: number): string {
  let y = Math.min(Math.max(lat, -90), 90) + 90
  let x = ((((lng + 180) % 360) + 360) % 360)
  if (y >= 180) y = 180 - 0.00001
  let code = ''
  for (let i = 0; i < PAIR_RES.length; i++) {
    const res = PAIR_RES[i]
    const yd = Math.floor(y / res)
    const xd = Math.floor(x / res)
    y -= yd * res
    x -= xd * res
    code += ALPHABET[yd] + ALPHABET[xd]
    if (i === 3) code += SEPARATOR
  }
  return code
}

export function decodePlusCode(raw: string): { lat: number; lng: number } | null {
  const code = raw.trim().toUpperCase()
  const plus = code.indexOf(SEPARATOR)
  if (plus !== SEPARATOR_POS) return null
  const clean = code.replace(SEPARATOR, '').replace(/0+$/, '')
  if (clean.length < 2 || !isValidCodeChars(clean)) return null

  let lat = -90
  let lng = -180
  let latPlace = 20
  let lngPlace = 20

  const pairLen = Math.min(10, clean.length - (clean.length % 2))
  for (let i = 0; i < pairLen; i += 2) {
    latPlace = PAIR_RES[i / 2]
    lngPlace = PAIR_RES[i / 2]
    lat += ALPHABET.indexOf(clean[i]) * latPlace
    lng += ALPHABET.indexOf(clean[i + 1]) * lngPlace
  }

  for (let i = 10; i < clean.length; i++) {
    latPlace /= 5
    lngPlace /= 4
    const v = ALPHABET.indexOf(clean[i])
    lat += Math.floor(v / 4) * latPlace
    lng += (v % 4) * lngPlace
  }

  return { lat: lat + latPlace / 2, lng: lng + lngPlace / 2 }
}

export function recoverShortPlusCode(
  shortCode: string,
  refLat: number,
  refLng: number,
): { lat: number; lng: number } | null {
  const code = shortCode.trim().toUpperCase()
  const plus = code.indexOf(SEPARATOR)
  if (plus < 2 || plus >= SEPARATOR_POS || plus % 2 !== 0) return null
  const clean = code.replace(SEPARATOR, '')
  if (!isValidCodeChars(clean)) return null

  const padLen = SEPARATOR_POS - plus
  const refCode = encodePlusCode(refLat, refLng)
  const recovered = refCode.slice(0, padLen) + code
  const decoded = decodePlusCode(recovered)
  if (!decoded) return null

  const res = Math.pow(BASE, 2 - padLen / 2)
  let { lat, lng } = decoded
  if (lat - refLat > res / 2 && lat - res >= -90) lat -= res
  else if (lat - refLat < -res / 2 && lat + res <= 90) lat += res
  if (lng - refLng > res / 2) lng -= res
  else if (lng - refLng < -res / 2) lng += res
  return { lat, lng }
}

export async function parsePlusCodeOrMapLink(
  raw: string,
  refLat: number,
  refLng: number,
): Promise<{ lat: number; lng: number; label?: string } | null> {
  const text = raw.trim()
  if (!text) return null

  // 1. Full Plus Code anywhere in input (e.g. "6P593JW9+XC" or "6P593JW9+XCM")
  const fullMatch = text.match(/\b([23456789CFGHJMPQRVWX]{8}\+[23456789CFGHJMPQRVWX]{2,5})\b/i)
  if (fullMatch) {
    const decoded = decodePlusCode(fullMatch[1])
    if (decoded) {
      const rest = text.replace(fullMatch[0], '').replace(/^[\s,]+|[\s,]+$/g, '')
      return { ...decoded, label: rest ? rest.slice(0, 60) : fullMatch[1].toUpperCase() }
    }
  }

  // 2. Short Plus Code (e.g. "3JW9+XC Bandung, West Java" or "3JW9+XC")
  const shortMatch = text.match(/\b([23456789CFGHJMPQRVWX]{4,6}\+[23456789CFGHJMPQRVWX]{2,5})\b/i)
  if (shortMatch) {
    const shortCode = shortMatch[1].toUpperCase()
    const locality = text.replace(shortMatch[0], '').replace(/^[\s,]+|[\s,]+$/g, '')
    let rLat = refLat
    let rLng = refLng
    if (locality) {
      try {
        const res = await fetch(
          'https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(locality),
        )
        if (res.ok) {
          const list = (await res.json()) as Array<{ lat?: string; lon?: string }>
          if (list[0]?.lat && list[0]?.lon) {
            rLat = Number(list[0].lat)
            rLng = Number(list[0].lon)
          }
        }
      } catch {
        // Fall back to current minimap coordinates
      }
    }
    const decoded = recoverShortPlusCode(shortCode, rLat, rLng)
    if (decoded) {
      return { ...decoded, label: locality ? locality.slice(0, 60) : shortCode }
    }
  }

  // 3. Google Maps URLs
  let label: string | undefined
  const placeMatch = text.match(/\/maps\/place\/([^/@?]+)/i)
  if (placeMatch) {
    try {
      label = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).slice(0, 60)
    } catch {
      // ignore malformed URI
    }
  }
  const exact = text.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/)
  if (exact) {
    const lat = Number(exact[1]),
      lng = Number(exact[2])
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng, label }
  }
  const at = text.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/)
  if (at) {
    const lat = Number(at[1]),
      lng = Number(at[2])
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng, label }
  }
  const query = text.match(/[?&](?:q|ll|destination)=(-?\d+(?:\.\d+)?)(?:,|%2C)\s*(-?\d+(?:\.\d+)?)/i)
  if (query) {
    const lat = Number(query[1]),
      lng = Number(query[2])
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng, label }
  }

  return null
}
