// «Se guarda en:» control segmentado de dos opciones + botón «?» con la explicación.
//
// ❌ Un <select> con «Base de datos / Carpeta local»: jerga que quien no programa no entiende.
// ✅ Dos opciones con nombre claro y ayuda corta. <input type="radio"> nativos dentro de un
//    role="radiogroup": el teclado (flechas, Tab) y el lector de pantalla funcionan solos.
import { useRef, useState } from 'react'
import { Icon } from '../../lib/Icon'
import { useDismiss } from '../../lib/useDismiss'

export type Destination = 'db' | 'local'

type SaveDestinationProps = {
  value: Destination
  onChange: (destination: Destination) => void
  folderSupported: boolean
}

const OPTIONS: { value: Destination; label: string; help: string; icon: 'database' | 'laptop' }[] = [
  { value: 'db', label: 'En la aplicación', help: 'Disponible en tu cuenta desde cualquier equipo', icon: 'database' },
  {
    value: 'local',
    label: 'En una carpeta de mi equipo',
    help: 'Archivos .html en tu computador. Solo Chrome o Edge',
    icon: 'laptop',
  },
]

export function SaveDestination({ value, onChange, folderSupported }: SaveDestinationProps) {
  return (
    <div className="save-destination">
      <span className="field-label" id="save-destination-label">
        Se guarda en:
      </span>
      <div className="segmented" role="radiogroup" aria-labelledby="save-destination-label">
        {OPTIONS.map((option) => {
          const disabled = option.value === 'local' && !folderSupported
          const title = disabled
            ? 'Tu navegador no permite usar carpetas del equipo (funciona en Chrome y Edge). Puedes traer un archivo con Insertar / Importar > Importar HTML.'
            : option.help
          return (
            <label key={option.value} title={title} className={disabled ? 'disabled' : undefined}>
              <input
                type="radio"
                name="save-destination"
                value={option.value}
                checked={value === option.value}
                disabled={disabled}
                onChange={() => onChange(option.value)}
              />
              <span>
                <Icon name={option.icon} /> {option.label}
              </span>
            </label>
          )
        })}
      </div>
      <HelpPopover />
      {!folderSupported && (
        /* ❌ Antes: frase larga a ancho completo = fila extra. ✅ Ahora: aviso corto en la misma línea; el detalle
           completo sigue en el title de la opción desactivada. */
        <span className="muted help-inline">Carpetas: solo Chrome o Edge.</span>
      )}
    </div>
  )
}

// Popover NO modal: no bloquea la página. Escape o clic fuera lo cierran; Escape devuelve el foco al «?».
function HelpPopover() {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useDismiss(open, rootRef, () => setOpen(false))

  return (
    <div
      className="help-popover"
      ref={rootRef}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation()
          setOpen(false)
          triggerRef.current?.focus()
        }
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className="help-trigger"
        aria-expanded={open}
        aria-controls="save-help"
        aria-label="Ayuda: dónde se guardan las plantillas"
        title="¿Qué significa esto?"
        onClick={() => setOpen((o) => !o)}
      >
        ?
      </button>
      {open && (
        <div id="save-help" className="help-popover-body" role="dialog" aria-label="Dónde se guardan las plantillas">
          <p>
            <strong>En la aplicación:</strong> la plantilla queda en tu cuenta y la ves desde cualquier equipo. Es lo
            más cómodo para el día a día y para rellenar y generar PDF.
          </p>
          <p>
            <strong>En una carpeta de mi equipo:</strong> se guarda un archivo .html en una carpeta de tu computador.
            Úsalo si quieres tenerlo como archivo propio (copias, otros programas). Solo en Chrome o Edge.
          </p>
          <p>
            <strong>Categoría:</strong> sirve para ordenar tus plantillas por temas, por ejemplo «Informes &gt; 2026».
            Es opcional.
          </p>
        </div>
      )}
    </div>
  )
}
