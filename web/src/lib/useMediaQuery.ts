// ¿Se cumple una media query de CSS? Es un valor DERIVADO del navegador (no se copia a un useState):
// useSyncExternalStore lo lee y se re-renderiza solo cuando la media query cambia.
//
//   ❌ useState + useEffect + addEventListener('resize'): un render por detrás y más código.
//   ✅ useSyncExternalStore(subscribe, getSnapshot)
import { useCallback, useSyncExternalStore } from 'react'

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (notify: () => void) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', notify)
      return () => list.removeEventListener('change', notify)
    },
    [query],
  )
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches)
}
