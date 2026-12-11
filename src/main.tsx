import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import mainImage from './assets/main.png'
import './index.css'
import App from './App.tsx'

const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
if (favicon) {
  favicon.href = mainImage
  favicon.type = 'image/png'
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
