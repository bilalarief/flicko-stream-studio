// A plain script can report module-loading failures even if the editor cannot start.
if (/^\/(demo|mobile|studio|pair|account)(\/|$)/.test(location.pathname)) {
  const panel = document.createElement('div')
  panel.style.cssText =
    'padding:36px 22px;background:#16151c;color:#fff;font:16px/1.6 system-ui;min-height:100vh;box-sizing:border-box'
  panel.textContent = 'Layercast · Loading the editor…'
  document.getElementById('root').appendChild(panel)
  setTimeout(() => {
    if (!panel.isConnected) return
    panel.textContent = 'This device reached Layercast, but the editor did not load. '
    const reload = document.createElement('a')
    reload.href = location.href
    reload.style.color = '#c8b3ff'
    reload.textContent = 'Reload the page'
    reload.onclick = (event) => {
      event.preventDefault()
      location.reload()
    }
    panel.appendChild(reload)
  }, 12000)
}
