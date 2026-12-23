import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import '@fontsource-variable/noto-sans-arabic/wght.css'
import './index.css'
import { App } from './App'
import { AuthProvider } from './lib/auth'
import { qc } from './lib/db'

createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={qc}><BrowserRouter><AuthProvider><App /></AuthProvider></BrowserRouter></QueryClientProvider></StrictMode>)
if ('serviceWorker' in navigator && import.meta.env.PROD) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(console.error))
