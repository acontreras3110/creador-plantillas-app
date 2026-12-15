// `lazy` se llama una sola vez, fuera de cualquier render: Amplify UI y su CSS se descargan solo
// cuando hay login configurado.
import { lazy } from 'react'

export const LazyAuthGate = lazy(() => import('./AuthGate').then((m) => ({ default: m.AuthGate })))
