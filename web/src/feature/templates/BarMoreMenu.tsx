// Menú «⋯ Más» de la barra de plantilla: acciones secundarias (borrar, copiar a archivo, carpeta).
//
// ❌ Un botón suelto por cada acción rara: la barra crece y asusta a quien no la conoce.
// ✅ Lo importante siempre a la vista; lo ocasional dentro de un menú. Mismo patrón accesible que
//    UserMenu (WAI-ARIA «menu button»): aria-haspopup/expanded, role="menu", flechas, Escape y clic fuera.
import { useRef, useState } from 'react'
import { useDismiss } from '../../lib/useDismiss'
import { useMenuKeys } from '../../lib/useMenuKeys'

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

  // Clic fuera cierra, también sobre la hoja del editor (un iframe: su clic no llega al document).
  useDismiss(open, rootRef, () => setOpen(false))

  // Teclado (foco inicial, flechas, Escape, Tab): hook compartido con UserMenu. Los ítems desactivados se saltan.
  const { close, onKeyDown } = useMenuKeys(open, setOpen, rootRef, triggerRef, '[role="menuitem"]:not(:disabled)')

  if (items.length === 0) return null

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
