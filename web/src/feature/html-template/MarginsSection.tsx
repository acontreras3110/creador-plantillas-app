// Tarjeta «Tamaño y márgenes». Componente CONTROLADO y sin estado propio: pinta lo que hay en el
// HTML y avisa de cada cambio.
import { DEFAULT_MARGINS, type Margins } from './margins'
import { PAGE_SIZES, type PageSize } from './pageSize'
import { Icon } from '../../lib/Icon'

const SIDES: [keyof Margins, string][] = [['top', 'Arriba'], ['bottom', 'Abajo'], ['left', 'Izquierda'], ['right', 'Derecha']]

type MarginsSectionProps = {
  pageSize: PageSize
  onPageSizeChange: (next: PageSize) => void
  margins: Margins | null // null = la plantilla usa sus propios estilos
  onChange: (next: Margins | null) => void
}

export function MarginsSection({ pageSize, onPageSizeChange, margins, onChange }: MarginsSectionProps) {
  return (
    <details className="panel-card">
      <summary>
        <Icon name="ruler" /> Tamaño y márgenes
      </summary>
      <div className="variable-form">
        <label>
          Tamaño de la hoja
          <select value={pageSize} onChange={(e) => onPageSizeChange(e.target.value as PageSize)}>
            {Object.entries(PAGE_SIZES).map(([value, { label, detail }]) => (
              <option key={value} value={value}>
                {label} ({detail})
              </option>
            ))}
          </select>
        </label>
        {!margins ? (
          <>
            <p className="muted">Márgenes: los del propio documento.</p>
            <button type="button" onClick={() => onChange(DEFAULT_MARGINS)}>
              Ajustar márgenes
            </button>
          </>
        ) : (
          <>
            {SIDES.map(([side, label]) => (
              <label key={side}>
                {label}: {margins[side]} cm
                <input
                  type="range"
                  min={0}
                  max={5}
                  step={0.1}
                  value={margins[side]}
                  onChange={(e) => onChange({ ...margins, [side]: Number(e.target.value) })}
                />
              </label>
            ))}
            <button type="button" onClick={() => onChange(null)}>
              Volver a los originales
            </button>
          </>
        )}
      </div>
    </details>
  )
}
