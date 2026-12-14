// Tarjeta «Marca de agua» del panel. Componente CONTROLADO y sin estado propio: pinta la marca
// que hay en el HTML y avisa de cada cambio.
import { ImageButton } from './ImageTools'
import { DEFAULT_WATERMARK, type Horizontal, type Vertical, type Watermark } from './watermark'
import { Icon } from '../../lib/Icon'

const VERTICAL: [Vertical, string][] = [['top', 'Arriba'], ['middle', 'Medio'], ['bottom', 'Abajo']]
const HORIZONTAL: [Horizontal, string][] = [['left', 'Izquierda'], ['center', 'Centro'], ['right', 'Derecha']]

type WatermarkSectionProps = {
  watermark: Watermark | null
  onChange: (next: Watermark | null) => void
}

export function WatermarkSection({ watermark, onChange }: WatermarkSectionProps) {
  return (
    <details className="panel-card">
      <summary>
        <Icon name="drop" /> Marca de agua
      </summary>
      <div className="variable-form">
        <p className="muted">Imagen transparente que sale en todas las hojas del PDF.</p>
        <ImageButton
          label={watermark ? 'Cambiar imagen' : 'Cargar imagen'}
          onPick={(src) => onChange({ ...DEFAULT_WATERMARK, ...watermark, src })}
        />

        {watermark && (
          <>
            <div className="position-grid" role="group" aria-label="Posición">
              {VERTICAL.map(([v, vLabel]) =>
                HORIZONTAL.map(([h, hLabel]) => (
                  <button
                    key={`${v}-${h}`}
                    type="button"
                    title={`${vLabel} · ${hLabel}`}
                    aria-label={`${vLabel} · ${hLabel}`}
                    aria-pressed={watermark.vertical === v && watermark.horizontal === h}
                    onClick={() => onChange({ ...watermark, vertical: v, horizontal: h })}
                  >
                    ●
                  </button>
                )),
              )}
            </div>
            <label>
              Tamaño: {watermark.size}%
              <input type="range" min={10} max={100} value={watermark.size} onChange={(e) => onChange({ ...watermark, size: Number(e.target.value) })} />
            </label>
            <label>
              Intensidad: {watermark.opacity}%
              <input type="range" min={5} max={100} value={watermark.opacity} onChange={(e) => onChange({ ...watermark, opacity: Number(e.target.value) })} />
            </label>
            <button type="button" onClick={() => onChange(null)}>
              Quitar marca de agua
            </button>
          </>
        )}
      </div>
    </details>
  )
}
