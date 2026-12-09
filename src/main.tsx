import { createRoot } from 'react-dom/client'
import '@fontsource-variable/plus-jakarta-sans/wght.css'
import '@fontsource-variable/outfit/wght.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import App from './App'
import './styles.css'

createRoot(document.getElementById('root')!).render(<App />)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
  }, { once: true })
}

if ('clearAppBadge' in navigator) {
  const clearBadge = () => { void navigator.clearAppBadge().catch(() => undefined) }
  clearBadge()
  window.addEventListener('focus', clearBadge)
}
