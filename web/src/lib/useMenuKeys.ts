// Teclado de un «menu button» (WAI-ARIA), común a UserMenu y BarMoreMenu: foco en el primer ítem al abrir,
// flechas / Inicio / Fin, Escape (cierra y devuelve el foco al botón) y Tab (cierra, el foco sigue su camino).
// El clic fuera lo cierra useDismiss; este hook solo cubre el teclado.
import { useEffect, type KeyboardEvent, type RefObject } from 'react'

export function useMenuKeys(
  open: boolean,
  setOpen: (open: boolean) => void,
  rootRef: RefObject<HTMLElement | null>,
  triggerRef: RefObject<HTMLElement | null>,
  itemSelector: string,
) {
  const items = () => Array.from(rootRef.current?.querySelectorAll<HTMLElement>(itemSelector) ?? [])

  // Al abrir, el foco pasa al primer elemento (así el teclado funciona de inmediato).
  useEffect(() => {
    if (open) items()[0]?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al abrir
  }, [open])

  const close = (restoreFocus: boolean) => {
    setOpen(false)
    if (restoreFocus) triggerRef.current?.focus()
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (!open) return
    if (e.key === 'Escape') {
      e.stopPropagation()
      close(true)
      return
    }
    const list = items()
    const i = list.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'ArrowDown') list[(i + 1) % list.length]?.focus()
    else if (e.key === 'ArrowUp') list[(i - 1 + list.length) % list.length]?.focus()
    else if (e.key === 'Home') list[0]?.focus()
    else if (e.key === 'End') list[list.length - 1]?.focus()
    else if (e.key === 'Tab') setOpen(false) // el foco sigue su camino natural
    else return
    if (e.key !== 'Tab') e.preventDefault()
  }

  return { close, onKeyDown }
}
