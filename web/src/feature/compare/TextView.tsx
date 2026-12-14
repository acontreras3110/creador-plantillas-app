// Vista «Texto»: diff por palabra, página a página.
// El texto extraído del PDF es DATOS NO FIABLES: se pinta como hijo de <ins>/<del>/<span>
// (React lo escapa). ❌ dangerouslySetInnerHTML.
import { useState } from 'react'
import { noTextMessage, type CompareResult } from './comparePdfs'
import { Icon } from '../../lib/Icon'
import { plural } from '../../lib/plural'

export function TextView({ result }: { result: CompareResult }) {
  const [onlyChanged, setOnlyChanged] = useState(true)
  const pages = onlyChanged ? result.pages.filter((p) => p.textChanges > 0) : result.pages

  return (
    <section aria-label="Diferencias de texto">
      {(result.noTextA || result.noTextB) && (
        <p className="compare-warn" role="note">
          <Icon name="warning" /> {noTextMessage(result)} La vista «Visual» sí funciona.
        </p>
      )}
      <label className="compare-check">
        <input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} /> Solo
        páginas con cambios
      </label>
      {pages.length === 0 && <p className="muted">No hay diferencias de texto.</p>}
      {pages.map((p) => (
        <article key={p.page} className="compare-page">
          <h3>
            Página {p.page} <span className="muted">· {plural(p.textChanges, 'diferencia')}</span>
          </h3>
          {p.textGaveUp && <p className="compare-warn">
              <Icon name="warning" /> Página demasiado distinta: se muestra completa como cambiada.</p>}
          <p className="compare-text">
            {p.segments.map((s, i) =>
              s.type === 'add' ? (
                <ins key={i}>{s.text}</ins>
              ) : s.type === 'del' ? (
                <del key={i}>{s.text}</del>
              ) : (
                <span key={i}>{s.text}</span>
              ),
            )}
          </p>
        </article>
      ))}
    </section>
  )
}
