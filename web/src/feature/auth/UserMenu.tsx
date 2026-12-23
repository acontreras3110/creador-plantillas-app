// Menú de usuario de la cabecera: agrupa «Mis PDF», el tema y «Cerrar sesión».
//
// ❌ Un botón suelto por cada cosa en la cabecera: no cuadran con las pestañas y no caben en móvil.
// ✅ Un solo botón con un desplegable. Patrón accesible de «menu button» (WAI-ARIA):
//    aria-haspopup + aria-expanded en el botón, role="menu"/"menuitem" en la lista,
//    Escape / clic fuera / elegir cierran, y Escape o elegir devuelven el foco al botón.
//
// El estado `open` es local: nadie fuera necesita saber si el menú está abierto.
import { useEffect, useRef, useState } from 'react'
import { storageEnabled, authEnabled } from './config'
import { SignOutButton } from './SignOutButton'
import { setTheme, useTheme } from '../../lib/theme'
import { useDismiss } from '../../lib/useDismiss'
import { Icon } from '../../lib/Icon'

export function UserMenu({ openPdfs, pdfsActive }: { openPdfs: () => void; pdfsActive: boolean }) {
  const theme = useTheme()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const items = () => Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])

  // Mientras está abierto: clic fuera cierra (sin robar el foco a donde se hizo clic), también sobre
  // la hoja del editor (iframe). ✅ Los listeners existen solo abierto y se limpian al cerrar.
  useDismiss(open, rootRef, () => setOpen(false))

  // Al abrir, el foco pasa al primer elemento (así el teclado funciona de inmediato).
  useEffect(() => {
    if (open) items()[0]?.focus()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al abrir
  }, [open])

  const close = (restoreFocus: boolean) => {
    setOpen(false)
    if (restoreFocus) triggerRef.current?.focus()
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && open) {
      e.stopPropagation()
      close(true)
      return
    }
    if (!open) return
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

  return (
    <div className="user-menu" ref={rootRef} onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        className="user-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Menú de usuario"
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="user" />
        <Icon name="chevronDown" />
      </button>
      {open && (
        // Elegir una opción cierra el menú (el clic burbujea hasta aquí, también el de «Cerrar sesión»).
        <div className="user-menu-list" role="menu" aria-label="Cuenta" onClick={() => close(true)}>
          {storageEnabled && (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              aria-current={pdfsActive ? 'true' : undefined}
              onClick={openPdfs}
            >
              <Icon name="file" /> Mis PDF
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          >
            <Icon name={theme === 'dark' ? 'sun' : 'moon'} /> {theme === 'dark' ? 'Claro' : 'Oscuro'}
          </button>
          {authEnabled && (
            <>
              <div className="user-menu-sep" role="separator" />
              <SignOutButton menuItem />
            </>
          )}
        </div>
      )}
    </div>
  )
}
