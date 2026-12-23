// Zoom de la hoja (Diseño, Vista previa y vista previa del formulario), con la opción «Ajustar» al ancho de la mesa.
//
// Se guarda SOLO lo que elegiste (null = nada todavía); el zoom que se aplica es DERIVADO:
//   ❌ useEffect(() => { if (pantallaEstrecha) setZoom('fit') })  -> pisaría tu elección.
//   ✅ zoom = elegido ?? (pantalla estrecha ? 'fit' : el de siempre)
import { useEffect, useState, useSyncExternalStore } from 'react'

export type Zoom = number | 'fit'

const narrow = window.matchMedia('(max-width: 700px)')
const subscribe = (notify: () => void) => {
  narrow.addEventListener('change', notify)
  return () => narrow.removeEventListener('change', notify)
}

// Fuera del componente: cambiar de vista lo desmonta, y la elección debe seguir ahí.
const chosen = new Map<string, Zoom>()

/** "8.5in" o "210mm" -> px de CSS. */
const toPx = (length: string) => parseFloat(length) * (length.endsWith('mm') ? 96 / 25.4 : 96)

// `fallback` puede ser 'fit' (ajustar al ancho por defecto, como la vista «Rellenar»).
export function useSheetZoom(view: 'design' | 'preview' | 'fill', fallback: Zoom, paperWidth: string) {
  const isNarrow = useSyncExternalStore(subscribe, () => narrow.matches)
  const [choice, setChoice] = useState<Zoom | null>(() => chosen.get(view) ?? null)
  const zoom = choice ?? (isNarrow ? 'fit' : fallback)
  const fallbackScale = fallback === 'fit' ? 0.6 : fallback // antes de medir la mesa

  // El ancho disponible vive en el DOM: ResizeObserver avisa al girar el móvil o cambiar la ventana.
  // Ref por callback (un useState) y no useRef: en el formulario la mesa aparece DESPUÉS, cuando
  // llega la respuesta; así el efecto se entera y empieza a observarla.
  const [desk, deskRef] = useState<HTMLDivElement | null>(null)
  const [deskWidth, setDeskWidth] = useState(0)
  useEffect(() => {
    if (!desk) return
    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0
      if (width > 0) setDeskWidth(width) // oculta (otra pestaña) mide 0: se conserva el último
    })
    observer.observe(desk)
    return () => observer.disconnect()
  }, [desk])

  function setZoom(next: Zoom) {
    chosen.set(view, next)
    setChoice(next)
  }

  const fit = deskWidth > 0 ? Math.min(1.25, deskWidth / toPx(paperWidth)) : fallbackScale
  return { zoom, setZoom, scale: zoom === 'fit' ? fit : zoom, deskRef }
}
