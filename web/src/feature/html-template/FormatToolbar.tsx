// Barra de formato de la vista Diseño. Solo PINTA el estado que le llega y pide cambios: quien
// toca el documento del iframe es DesignEditor.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon, type IconName } from '../../lib/Icon'
import { FONTS, MAX_SIZE, MIN_SIZE, type BlockTag, type FormatState, type ListTag } from './textFormat'

export type FormatAction =
  | { type: 'exec'; command: 'bold' | 'italic' | 'underline' }
  | { type: 'history'; direction: -1 | 1 }
  | { type: 'block'; tag: BlockTag }
  | { type: 'font'; stack: string }
  | { type: 'size'; size: number }
  | { type: 'step'; delta: -1 | 1 }
  | { type: 'color'; color: string }
  | { type: 'colorEnd' } // se cerró el selector: todo lo arrastrado es UN paso de deshacer
  | { type: 'align'; align: string }
  | { type: 'list'; tag: ListTag }
  | { type: 'lineHeight'; value: string }
  | { type: 'clear' }
  | { type: 'indent'; delta: -1 | 1 }
  | { type: 'link'; url: string; label: string } // label: texto si no hay selección
  | { type: 'unlink' }
  | { type: 'pageBreak' }

type FormatToolbarProps = {
  format: FormatState
  onAction: (action: FormatAction, options?: { range?: Range | null; focus?: boolean }) => void
  getRange: () => Range | null // la selección del iframe AHORA (para el tamaño y los enlaces)
  onLink: () => void // abre el diálogo de enlace
}

const BLOCK_OPTIONS: { value: BlockTag; label: string }[] = [
  { value: 'p', label: 'Párrafo' },
  { value: 'h1', label: 'Título 1' },
  { value: 'h2', label: 'Título 2' },
  { value: 'h3', label: 'Título 3' },
]
const LINE_HEIGHTS = ['1', '1.15', '1.5', '2']
const ALIGNS: { value: string; label: string; icon: IconName }[] = [
  { value: 'left', label: 'Alinear a la izquierda', icon: 'alignLeft' },
  { value: 'center', label: 'Centrar', icon: 'alignCenter' },
  { value: 'right', label: 'Alinear a la derecha', icon: 'alignRight' },
  { value: 'justify', label: 'Justificar', icon: 'alignJustify' },
]

export function FormatToolbar({ format, onAction, getRange, onLink }: FormatToolbarProps) {
  // Lo que se está ESCRIBIENDO en el tamaño; null = se muestra el de la selección.
  const [draft, setDraft] = useState<string | null>(null)
  // ❌ Leer `draft` al aplicar: Enter devuelve el foco al documento y el blur llega ANTES de
  //    re-renderizar, con el valor viejo (se aplicaba dos veces). ✅ La ref se vacía al instante.
  const draftRef = useRef<string | null>(null)
  const write = (value: string | null) => {
    draftRef.current = value
    setDraft(value)
  }
  // Selección que había al entrar al campo: es la que se cambia, aunque luego pinches en otra.
  const rangeRef = useRef<Range | null>(null)

  // ❌ onChange de React salta en cada `input` (mientras arrastras). El "ya elegí" es el evento
  //    `change` NATIVO, que React no expone por separado: se escucha a mano.
  const colorInputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const input = colorInputRef.current!
    const end = () => onAction({ type: 'colorEnd' })
    input.addEventListener('change', end)
    return () => input.removeEventListener('change', end)
  })

  function commitSize(focus: boolean) {
    const text = draftRef.current
    if (text === null) return
    write(null)
    const size = Number(text)
    if (!text.trim() || !Number.isFinite(size)) return
    onAction({ type: 'size', size: Math.min(MAX_SIZE, Math.max(MIN_SIZE, size)) }, { range: rangeRef.current, focus })
  }

  const knownFont = FONTS.some((f) => f.name === format.font)
  const knownHeight = LINE_HEIGHTS.includes(format.lineHeight)
  const [expanded, setExpanded] = useState(false) // solo se nota en pantalla estrecha

  return (
    <div className={`design-format${expanded ? ' expanded' : ''}`} role="toolbar" aria-label="Formato">
      <div className="format-group format-main">
        <FormatButton label="Deshacer" title="Deshacer (Ctrl+Z)" onClick={() => onAction({ type: 'history', direction: -1 })}>
          <Icon name="undo" />
        </FormatButton>
        <FormatButton label="Rehacer" title="Rehacer (Ctrl+Y)" onClick={() => onAction({ type: 'history', direction: 1 })}>
          <Icon name="redo" />
        </FormatButton>
      </div>

      <div className="format-group">
        <select
          className="format-block"
          aria-label="Estilo de párrafo"
          title="Estilo de párrafo"
          value={format.block}
          onChange={(e) => onAction({ type: 'block', tag: e.target.value as BlockTag })}
        >
          {/* Sin un valor único (o sin cursor): se ve el NOMBRE del desplegable. */}
          {format.block === '' && <option value="">Estilo</option>}
          {BLOCK_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Fuente"
          title="Fuente (las que se ven igual en el PDF)"
          className="format-font"
          value={format.font}
          onChange={(e) => {
            const font = FONTS.find((f) => f.name === e.target.value)
            if (font) onAction({ type: 'font', stack: font.stack })
          }}
        >
          {/* Fuente de la plantilla que no está en la lista: se muestra, no se puede elegir. */}
          {!knownFont && (
            <option value={format.font} disabled>
              {format.font || 'Fuente'}
            </option>
          )}
          {FONTS.map((f) => (
            <option key={f.name} value={f.name}>
              {f.name}
            </option>
          ))}
        </select>
        <span className="format-stepper" title="Tamaño de la fuente (pt)">
          <FormatButton label="Reducir tamaño" onClick={() => onAction({ type: 'step', delta: -1 })}>
            <Icon name="minus" />
          </FormatButton>
          <input
            type="number"
            className="format-size"
            aria-label="Tamaño de la fuente en puntos"
            placeholder="Tamaño"
            min={MIN_SIZE}
            max={MAX_SIZE}
            step="any"
            value={draft ?? format.size ?? ''}
            onFocus={() => (rangeRef.current = getRange()?.cloneRange() ?? null)}
            onChange={(e) => write(e.target.value)}
            // Con un respiro: si saliste pinchando en el documento, que el cursor llegue primero.
            onBlur={() => setTimeout(() => commitSize(false))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitSize(true)
              if (e.key === 'Escape') write(null)
            }}
          />
          <FormatButton label="Aumentar tamaño" onClick={() => onAction({ type: 'step', delta: 1 })}>
            <Icon name="plus" />
          </FormatButton>
        </span>
      </div>

      <div className="format-group format-main">
        <FormatButton
          label="Negrita"
          title="Negrita (Ctrl+B)"
          active={format.bold}
          onClick={() => onAction({ type: 'exec', command: 'bold' })}
        >
          <b>B</b>
        </FormatButton>
        <FormatButton
          label="Cursiva"
          title="Cursiva (Ctrl+I)"
          active={format.italic}
          onClick={() => onAction({ type: 'exec', command: 'italic' })}
        >
          <i>I</i>
        </FormatButton>
        <FormatButton
          label="Subrayado"
          title="Subrayado (Ctrl+U)"
          active={format.underline}
          onClick={() => onAction({ type: 'exec', command: 'underline' })}
        >
          <u>U</u>
        </FormatButton>
        <input
          ref={colorInputRef}
          type="color"
          onBlur={() => onAction({ type: 'colorEnd' })}
          className="format-color"
          aria-label="Color del texto"
          title="Color del texto"
          value={format.color}
          onChange={(e) => onAction({ type: 'color', color: e.target.value }, { focus: false })}
        />
        <FormatButton label="Quitar formato" onClick={() => onAction({ type: 'clear' })}>
          <Icon name="clear" />
        </FormatButton>
      </div>

      <div className="format-group">
        {ALIGNS.map((a) => (
          <FormatButton key={a.value} label={a.label} active={format.align === a.value} onClick={() => onAction({ type: 'align', align: a.value })}>
            <Icon name={a.icon} />
          </FormatButton>
        ))}
      </div>

      <div className="format-group">
        <FormatButton label="Lista con viñetas" active={format.list === 'ul'} onClick={() => onAction({ type: 'list', tag: 'ul' })}>
          <Icon name="bulletList" />
        </FormatButton>
        <FormatButton label="Lista numerada" active={format.list === 'ol'} onClick={() => onAction({ type: 'list', tag: 'ol' })}>
          <Icon name="numberList" />
        </FormatButton>
        <FormatButton
          label="Disminuir sangría"
          title="Disminuir sangría (Shift+Tab). Para salir del documento con el teclado: Esc y luego Tab"
          onClick={() => onAction({ type: 'indent', delta: -1 })}
        >
          <Icon name="outdent" />
        </FormatButton>
        <FormatButton
          label="Aumentar sangría"
          title="Aumentar sangría (Tab). Para salir del documento con el teclado: Esc y luego Tab"
          onClick={() => onAction({ type: 'indent', delta: 1 })}
        >
          <Icon name="indent" />
        </FormatButton>
        <select
          className="format-line"
          aria-label="Interlineado"
          title="Interlineado"
          value={format.lineHeight}
          onChange={(e) => onAction({ type: 'lineHeight', value: e.target.value })}
        >
          {!knownHeight && (
            <option value={format.lineHeight} disabled>
              {format.lineHeight ? `↕ ${format.lineHeight}` : 'Interlineado'}
            </option>
          )}
          {LINE_HEIGHTS.map((h) => (
            <option key={h} value={h}>
              ↕ {h}
            </option>
          ))}
        </select>
      </div>

      <div className="format-group">
        <FormatButton label="Enlace" title="Crear, editar o quitar un enlace (Ctrl+K)" onClick={onLink}>
          <Icon name="link" />
        </FormatButton>
        <FormatButton label="Insertar salto de página" onClick={() => onAction({ type: 'pageBreak' })}>
          <Icon name="pageBreak" />
        </FormatButton>
      </div>

      <button type="button" className="format-more" aria-expanded={expanded} onClick={() => setExpanded((now) => !now)}>
        {expanded ? 'Menos ▴' : 'Más ▾'}
      </button>
    </div>
  )
}

type FormatButtonProps = { label: string; title?: string; children: ReactNode; onClick: () => void; active?: boolean }

function FormatButton({ label, title = label, children, onClick, active }: FormatButtonProps) {
  return (
    <button
      type="button"
      title={title}
      aria-label={label}
      aria-pressed={active} // undefined en los botones que no son de "encendido/apagado"
      // mousedown + preventDefault: el clic NO quita el foco/selección del iframe.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
