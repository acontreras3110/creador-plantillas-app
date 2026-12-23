// Cierra un desplegable (menú, popover, panel) cuando se hace clic FUERA de él.
//
// ❌ Solo `document.addEventListener('pointerdown')`: un clic sobre la hoja del editor (un iframe) NO
//    llega al `document` de la página, y Escape tampoco si el foco está dentro del iframe.
// ✅ Además se escucha el `blur` de la ventana (el foco pasó a un iframe) y, si ese foco llegó por un
//    gesto del propio desplegable (`recentInside`, p. ej. insertar una variable), se escuchan el clic
//    y Escape DENTRO de ese iframe hasta que se cierre.
import { useEffect, useRef, type RefObject } from 'react'

export function useDismiss(
  open: boolean,
  rootRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  recentInside?: () => boolean,
) {
  // "Latest ref": el efecto depende solo de `open`; no se re-registra en cada render.
  const closeRef = useRef(onClose)
  const recentRef = useRef(recentInside)
  useEffect(() => {
    closeRef.current = onClose
    recentRef.current = recentInside
  })

  useEffect(() => {
    if (!open) return
    const close = () => closeRef.current()
    let stopFrame: (() => void) | null = null

    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close()
    }
    const onBlur = () => {
      const frame = document.activeElement
      if (!(frame instanceof HTMLIFrameElement)) return
      if (!recentRef.current?.()) return close()
      const doc = frame.contentDocument
      if (!doc) return
      stopFrame?.()
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') close()
      }
      doc.addEventListener('pointerdown', close)
      doc.addEventListener('keydown', onKey)
      stopFrame = () => {
        doc.removeEventListener('pointerdown', close)
        doc.removeEventListener('keydown', onKey)
      }
    }

    document.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('blur', onBlur)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('blur', onBlur)
      stopFrame?.()
    }
  }, [open, rootRef])
}
