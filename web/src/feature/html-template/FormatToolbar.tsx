// Barra de formato de la vista Diseño. Solo PINTA el estado que le llega y pide cambios: quien
// toca el documento del iframe es DesignEditor.
import { useEffect, useRef, useState } from 'react'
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
  | { type: 'pageBreak' }

type FormatToolbarProps = {
  format: FormatState
  onAction: (action: FormatAction, options?: { range?: Range | null; focus?: boolean }) => void
  getRange: () => Range | null // la selección del iframe AHORA (para el campo de tamaño)
}

const BLOCK_OPTIONS: { value: BlockTag; label: string }[] = [
  { value: 'p', label: 'Párrafo' },
  { value: 'h1', label: 'Título 1' },
  { value: 'h2', label: 'Título 2' },
  { value: 'h3', label: 'Título 3' },
]
const LINE_HEIGHTS = ['1', '1.15', '1.5', '2']
const ALIGNS = [
  { value: 'left', label: 'Alinear a la izquierda', text: '⯇' },
  { value: 'center', label: 'Centrar', text: '≡' },
  { value: 'right', label: 'Alinear a la derecha', text: '⯈' },
  { value: 'justify', label: 'Justificar', text: '☰' },
]

export function FormatToolbar({ format, onAction, getRange }: FormatToolbarProps) {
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

  return (
    <div className="design-format" role="toolbar" aria-label="Formato">
      <div className="format-group">
        <FormatButton label="Deshacer" text="↶" onClick={() => onAction({ type: 'history', direction: -1 })} />
        <FormatButton label="Rehacer" text="↷" onClick={() => onAction({ type: 'history', direction: 1 })} />
      </div>

      <div className="format-group">
        <select
          aria-label="Estilo de párrafo"
          title="Estilo de párrafo"
          value={format.block}
          onChange={(e) => onAction({ type: 'block', tag: e.target.value as BlockTag })}
        >
          {format.block === '' && <option value="">—</option>}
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
              {format.font || '—'}
            </option>
          )}
          {FONTS.map((f) => (
            <option key={f.name} value={f.name}>
              {f.name}
            </option>
          ))}
        </select>
      </div>

      <div className="format-group" title="Tamaño de la fuente (pt)">
        <FormatButton label="Reducir tamaño" text="−" onClick={() => onAction({ type: 'step', delta: -1 })} />
        <input
          type="number"
          className="format-size"
          aria-label="Tamaño de la fuente en puntos"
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
        <FormatButton label="Aumentar tamaño" text="+" onClick={() => onAction({ type: 'step', delta: 1 })} />
      </div>

      <div className="format-group">
        <FormatButton label="Negrita" text="B" active={format.bold} onClick={() => onAction({ type: 'exec', command: 'bold' })} />
        <FormatButton label="Cursiva" text="I" active={format.italic} onClick={() => onAction({ type: 'exec', command: 'italic' })} />
        <FormatButton
          label="Subrayado"
          text="U"
          active={format.underline}
          onClick={() => onAction({ type: 'exec', command: 'underline' })}
        />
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
        <FormatButton label="Quitar formato" text="⌫ Formato" onClick={() => onAction({ type: 'clear' })} />
      </div>

      <div className="format-group">
        {ALIGNS.map((a) => (
          <FormatButton
            key={a.value}
            label={a.label}
            text={a.text}
            active={format.align === a.value}
            onClick={() => onAction({ type: 'align', align: a.value })}
          />
        ))}
      </div>

      <div className="format-group">
        <FormatButton label="Lista con viñetas" text="•≡" active={format.list === 'ul'} onClick={() => onAction({ type: 'list', tag: 'ul' })} />
        <FormatButton label="Lista numerada" text="1.≡" active={format.list === 'ol'} onClick={() => onAction({ type: 'list', tag: 'ol' })} />
        <FormatButton
          label="Disminuir sangría"
          title="Disminuir sangría (Shift+Tab). Para salir del documento con el teclado: Esc y luego Tab"
          text="⇤"
          onClick={() => onAction({ type: 'indent', delta: -1 })}
        />
        <FormatButton
          label="Aumentar sangría"
          title="Aumentar sangría (Tab). Para salir del documento con el teclado: Esc y luego Tab"
          text="⇥"
          onClick={() => onAction({ type: 'indent', delta: 1 })}
        />
        <select
          aria-label="Interlineado"
          title="Interlineado"
          value={format.lineHeight}
          onChange={(e) => onAction({ type: 'lineHeight', value: e.target.value })}
        >
          {!knownHeight && (
            <option value={format.lineHeight} disabled>
              ↕ {format.lineHeight || '—'}
            </option>
          )}
          {LINE_HEIGHTS.map((h) => (
            <option key={h} value={h}>
              ↕ {h}
            </option>
          ))}
        </select>
      </div>

      <FormatButton label="Insertar salto de página" text="⤓ Salto de página" onClick={() => onAction({ type: 'pageBreak' })} />
    </div>
  )
}

type FormatButtonProps = { label: string; title?: string; text: string; onClick: () => void; active?: boolean }

function FormatButton({ label, title = label, text, onClick, active }: FormatButtonProps) {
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
      {text}
    </button>
  )
}
