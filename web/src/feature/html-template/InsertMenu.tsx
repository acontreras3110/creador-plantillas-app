// Menú «Insertar / Importar»: agrupa botones que ya traen su propio input, diálogo y avisos.
//
// ❌ {open && children} (o display:none): desmontaría sus estados, y un <dialog> dentro de algo
//    oculto no se ve.
// ✅ Los hijos están SIEMPRE montados; cerrado, el CSS oculta solo sus botones (menos el que
//    está trabajando: aria-busy), así los errores y avisos siguen a la vista.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { Icon } from '../../lib/Icon'

export function InsertMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listId = useId()

  // Clic fuera: cerrar. El clic en el documento (iframe) no llega aquí: se nota como `blur`.
  useEffect(() => {
    if (!open) return
    const close = () => setOpen(false)
    const outside = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close()
    }
    document.addEventListener('pointerdown', outside)
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('blur', close)
    }
  }, [open])

  // Capture: corre ANTES que el onClick del botón, así el diálogo que abra recuerda el foco
  // en el disparador (que sigue visible) y lo devuelve ahí al cerrarse.
  function pick(e: MouseEvent<HTMLDivElement>) {
    const button = (e.target as Element).closest('button')
    if (!open || button?.parentElement !== e.currentTarget) return
    triggerRef.current?.focus()
    setOpen(false)
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !open) return
    setOpen(false)
    triggerRef.current?.focus()
  }

  return (
    <div className="insert-menu" ref={rootRef} onKeyDown={onKeyDown}>
      <button ref={triggerRef} type="button" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
        <Icon name="plus" /> Insertar / Importar <Icon name="chevronDown" />
      </button>
      <div id={listId} className={`insert-list ${open ? 'open' : ''}`} onClickCapture={pick}>
        {children}
      </div>
    </div>
  )
}
