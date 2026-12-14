// Diálogo de enlace. No toca el documento: lee qué hay en la selección y pide la acción.
// Va FUERA de la barra de formato: dentro, los estilos de sus botones (planos) lo estropeaban.
// <dialog> nativo (como «Importar HTML»): foco atrapado, Esc cierra y devuelve el foco.
import { useImperativeHandle, useRef, useState, type FormEvent, type Ref } from 'react'
import { Icon } from '../../lib/Icon'
import type { FormatAction } from './FormatToolbar'
import { linkContext, normalizeUrl } from './link'

export type LinkDialogHandle = { open: () => void } // botón de la barra y Ctrl+K

type LinkDialogProps = {
  getRange: () => Range | null
  onAction: (action: FormatAction, options?: { range?: Range | null }) => void
  ref?: Ref<LinkDialogHandle>
}

// Lo que había al abrir: la acción se aplica a ESA selección.
type Target = { range: Range | null; editing: boolean; hasLink: boolean; hasText: boolean; blocked: string | null }

export function LinkDialog({ getRange, onAction, ref }: LinkDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [target, setTarget] = useState<Target>({ range: null, editing: false, hasLink: false, hasText: false, blocked: null })
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)

  // Se calcula en el EVENTO que abre, no en un efecto: la selección es la de este momento.
  function open() {
    const range = getRange()?.cloneRange() ?? null
    const context = range && linkContext(range.startContainer.ownerDocument!, range)
    setTarget({
      range,
      editing: !!context?.editable,
      hasLink: !!context?.links.length,
      hasText: !!range && !range.collapsed,
      blocked: context ? context.blocked : 'Haz clic en el documento para poner el cursor.',
    })
    setValue(context?.editable?.getAttribute('href') ?? '')
    setError(null)
    dialogRef.current?.showModal()
  }

  useImperativeHandle(ref, () => ({ open }))

  // Primero cerrar (devuelve el foco) y luego actuar (lo lleva al documento).
  function run(action: FormatAction) {
    dialogRef.current?.close()
    onAction(action, { range: target.range })
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const result = normalizeUrl(value)
    if (result.error !== undefined) return setError(result.error)
    run({ type: 'link', url: result.url, label: value.trim() })
  }

  return (
    <dialog ref={dialogRef} className="import-dialog link-dialog" aria-label="Enlace">
      <form onSubmit={handleSubmit} noValidate>
        <h2>{target.editing ? 'Editar enlace' : 'Crear enlace'}</h2>
        <label>
          Dirección
          <input
            type="text"
            inputMode="url"
            autoFocus
            value={value}
            placeholder="ejemplo.com, correo@ejemplo.com o {{enlace}}"
            aria-invalid={error !== null}
            disabled={target.blocked !== null}
            onChange={(e) => {
              setValue(e.target.value)
              setError(null)
            }}
          />
        </label>
        {!target.editing && !target.hasText && target.blocked === null && (
          <p className="muted">No hay texto seleccionado: se insertará la propia dirección.</p>
        )}
        {(error ?? target.blocked) && (
          <p className="error" role="alert">
            <Icon name="warning" /> {error ?? target.blocked}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={() => dialogRef.current?.close()}>
            Cancelar
          </button>
          {target.hasLink && (
            <button type="button" onClick={() => run({ type: 'unlink' })}>
              Quitar enlace
            </button>
          )}
          <button type="submit" className="primary" disabled={target.blocked !== null}>
            {target.editing ? 'Cambiar' : 'Crear'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
