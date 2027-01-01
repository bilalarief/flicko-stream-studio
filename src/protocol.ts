import type { Project, Scene } from './model'
export type Fix = { lat: number; lng: number; accuracy: number; heading: number | null; speed: number | null }
export type MapFeed = {
  session?: string
  blurred: boolean
  fix?: Fix
  targets?: Record<string, { lat: number; lng: number; title: string }>
}

export type Role = 'owner' | 'moderator' | 'viewer'
export type Access = { role: Role; publish: boolean; upload: boolean }
export type Member = Access & { id: string; name: string }
export type Snapshot = {
  id: string
  user: Member
  version: number
  publishedVersion: number
  draft: Project
  published: Scene | null
  hidden: boolean
  token?: string
  expires: number | null
  now: number
}
export type Entry = { name: string; action: string; target: string; created: string }
export type Asset = {
  id: string
  name: string
  mime: string
  size: number
  width: number
  height: number
  uploaded: string
  author: string
}
export type Status = { id: string; error: string; time: number; duration: number; playing: boolean }
export type Management = {
  members: Member[]
  log: Entry[]
  pending: { id: string; role: string; expires: number }[]
  assets: Asset[]
}
export type Output = { scene: Scene | null; version: number; now: number; transient?: boolean }
