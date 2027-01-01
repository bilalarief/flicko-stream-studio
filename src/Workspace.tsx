import { useEffect, useState, type ReactNode } from 'react'
import { Editor } from './Editor'
import { api, connect, useRoom, workspaceId } from './remote'
import { Playback } from './MediaView'
import './broadcast.css'

function Center({ children }: { children: ReactNode }) {
  return (
    <main className="portal">
      <div>
        <div className="brand">
          <img alt="" src="/mark.svg" />
          Flicko
        </div>
        {children}
        <hr />
        <a href="/demo">Start new demo</a>
      </div>
    </main>
  )
}

const route = location.pathname
const link = location.hash.slice(1)

function DemoEntry() {
  const [error, warn] = useState('')
  useEffect(() => {
    async function start() {
      const endpoint = route === '/pair' ? '/pair' : '/demo'
      const res = await api<{ id: string }>(endpoint, { key: link })
      location.replace('/studio/' + res.id)
    }
    void start().catch((e) => warn(e.message))
  }, [])
  return (
    <Center>
      {error ? (
        <p className="danger" role="alert">
          {error}
        </p>
      ) : (
        <p>Opening demo workspace…</p>
      )}
    </Center>
  )
}

function Dashboard() {
  const { state, denied, conflict } = useRoom()
  useEffect(connect, [])
  if (denied || !state)
    return (
      <Center>
        <p>{denied || conflict || 'Opening workspace…'}</p>
      </Center>
    )
  return (
    <Playback.Provider value={{ wid: state.id, silent: true }}>
      <Editor />
    </Playback.Provider>
  )
}

export function Workspace() {
  return workspaceId ? <Dashboard /> : <DemoEntry />
}
