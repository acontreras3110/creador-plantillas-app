// Vista «Lado a lado»: texto de A (borrado en rojo) y de B (añadido en verde) en dos columnas.
// Los lados se derivan de los segmentos ya calculados: nada se recalcula aquí.
import { useState } from 'react'
import { noTextMessage, type CompareResult } from './comparePdfs'
import { sideSegments } from './textDiff'
import { Icon } from '../../lib/Icon'

export function SideBySideView({ result }: { result: CompareResult }) {
  const [onlyChanged, setOnlyChanged] = useState(true)
  const pages = onlyChanged ? result.pages.filter((p) => p.textChanges > 0) : result.pages

  return (
    <section aria-label="Texto lado a lado">
      {(result.noTextA || result.noTextB) && (
        <p className="compare-warn" role="note">
          <Icon name="warning" /> {noTextMessage(result)}
        </p>
      )}
      <label className="compare-check">
        <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} /> Solo
        páginas con cambios
      </label>
      {pages.length === 0 && <p className="muted">No hay diferencias de texto.</p>}
      {pages.map((p) => (
        <article key={p.page} className="compare-page">
          <h3>Página {p.page}</h3>
          <div className="compare-cols">
            {(['a', 'b'] as const).map((side) => (
              <div key={side}>
                <h4>{side === 'a' ? `A · ${result.nameA}` : `B · ${result.nameB}`}</h4>
                <p className="compare-text">
                  {sideSegments(p.segments, side).map((s, i) =>
                    s.type === 'add' ? (
                      <ins key={i}>{s.text}</ins>
                    ) : s.type === 'del' ? (
                      <del key={i}>{s.text}</del>
                    ) : (
                      <span key={i}>{s.text}</span>
                    ),
                  )}
                </p>
              </div>
            ))}
          </div>
        </article>
      ))}
    </section>
  )
}
