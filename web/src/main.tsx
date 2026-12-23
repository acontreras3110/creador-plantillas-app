import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ReactQueryDevtools } from '@tanstack/react-query-devtools'
import './index.css'
import App from './App.tsx'
import { authEnabled } from './feature/auth/config'
import { LazyAuthGate } from './feature/auth/LazyAuthGate'

// Sin login: caché de datos del servidor en una sola instancia, creada fuera de los componentes.
// Con login hay una por usuario y la crea `AuthGate`.
const queryClient = new QueryClient()

const app = (
  <>
    <App />
    <ReactQueryDevtools initialIsOpen={false} />
  </>
)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {authEnabled ? (
      <Suspense fallback={<p className="muted">Cargando…</p>}>
        <LazyAuthGate>{app}</LazyAuthGate>
      </Suspense>
    ) : (
      <QueryClientProvider client={queryClient}>{app}</QueryClientProvider>
    )}
  </StrictMode>,
)
