// Menú «⋯ Más» de la barra de plantilla: acciones secundarias (borrar, copiar a archivo, carpeta).
//
// ❌ Un botón suelto por cada acción rara: la barra crece y asusta a quien no la conoce.
// ✅ Lo importante siempre a la vista; lo ocasional dentro de un menú. Mismo patrón accesible que
//    UserMenu (WAI-ARIA «menu button»): aria-haspopup/expanded, role="menu", flechas, Escape y clic fuera.
import { useEffect, useRef, useState } from 'react'
import { useDismiss } from '../../lib/useDismiss'

export type MoreMenuItem = {
  key: string
  label: string
  title: string // explicación al pasar el ratón
  onSelect: () => void
  disabled?: boolean
}

export function BarMoreMenu({ items }: { items: MoreMenuItem[] }) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const enabledItems = () =>
    Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)') ?? [])

  // Clic fuera cierra, también sobre la hoja del editor (un iframe: su clic no llega al document).
  useDismiss(open, rootRef, () => setOpen(false))

  // Al abrir, el foco pasa al primer elemento (el teclado funciona de inmediato).
  useEffect(() => {
    if (open) enabledItems()[0]?.focus()
  }, [open])

  if (items.length === 0) return null

  const close = (restoreFocus: boolean) => {
    setOpen(false)
    if (restoreFocus) triggerRef.current?.focus()
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return
    if (e.key === 'Escape') {
      e.stopPropagation()
      close(true)
      return
    }
    const list = enabledItems()
    const i = list.indexOf(document.activeElement as HTMLElement)
    if (e.key === 'ArrowDown') list[(i + 1) % list.length]?.focus()
    else if (e.key === 'ArrowUp') list[(i - 1 + list.length) % list.length]?.focus()
    else if (e.key === 'Home') list[0]?.focus()
    else if (e.key === 'End') list[list.length - 1]?.focus()
    else if (e.key === 'Tab') setOpen(false)
    else return
    if (e.key !== 'Tab') e.preventDefault()
  }

  return (
    <div className="more-menu" ref={rootRef} onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Más acciones: borrar, guardar como archivo nuevo, carpeta…"
        onClick={() => setOpen((o) => !o)}
      >
        ⋯ Más
      </button>
      {open && (
        <div className="more-menu-list" role="menu" aria-label="Más acciones de la plantilla">
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              tabIndex={-1}
              title={item.title}
              disabled={item.disabled}
              onClick={() => {
                close(true)
                item.onSelect()
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
