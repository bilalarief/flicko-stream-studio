import { MinimapDemo } from './Minimap'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/plus-jakarta-sans'
import '@fontsource-variable/plus-jakarta-sans/wght-italic.css'
import '@fontsource-variable/bricolage-grotesque/standard.css'
import { Preview } from './Renderer'

const root = createRoot(document.getElementById('root')!)
if (location.pathname.startsWith('/overlay/')) {
  const token = location.pathname.split('/')[2]
  if (/^[A-Za-z0-9_-]{43}$/.test(token))
    import('./Output').then(({ Output }) => root.render(<Output token={token} />))
} else if (location.pathname.startsWith('/tracker/')) {
  const [, , token, layerId] = location.pathname.split('/')
  if (/^[A-Za-z0-9_-]{43}$/.test(token) && /^[\w-]{1,80}$/.test(layerId || '')) {
    document.title = 'Flicko · Phone GPS'
    import('./PhoneTracker').then(({ PhoneTracker }) =>
      root.render(<PhoneTracker token={token} layerId={layerId} />),
    )
  }
} else if (location.pathname === '/minimap' || location.pathname === '/minimap.html') {
  document.title = 'Minimap HUD'
  root.render(<MinimapDemo />)
} else if (location.pathname === '/preview') {
  document.title = 'Flicko · Preview'
  root.render(<Preview />)
} else if (location.pathname === '/local') {
  import('./Editor').then(({ Editor }) => root.render(<Editor />))
} else {
  import('./Workspace').then(({ Workspace }) => root.render(<Workspace />))
}
