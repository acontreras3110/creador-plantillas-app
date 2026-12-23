// Vista «Visual»: A, B y la imagen de diferencias (rojo = píxeles distintos) de UNA página.
import { useState } from 'react'
import type { CompareResult, PageResult } from './comparePdfs'
import { useObjectUrl } from '../fill/useObjectUrl'
import { Icon } from '../../lib/Icon'

// Fuera del componente: identidad ESTABLE (es dependencia del efecto de useObjectUrl).
const asIs = (blob: Blob) => blob

function PageImage({ blob, alt, title }: { blob: Blob; alt: string; title: string }) {
  const url = useObjectUrl(blob, asIs)
  return (
    <figure>
      <figcaption>{title}</figcaption>
      {url ? <img src={url} alt={alt} /> : <p className="muted">Cargando…</p>}
    </figure>
  )
}

// Qué imágenes se ven: las tres juntas o una sola a lo ancho.
const PANELS = [
  ['all', 'Las tres'],
  ['a', 'A'],
  ['b', 'B'],
  ['diff', 'Diferencias'],
] as const

type Panel = (typeof PANELS)[number][0]

export function VisualView({ result }: { result: CompareResult }) {
  const [index, setIndex] = useState(0)
  const [panel, setPanel] = useState<Panel>('all')
  const page: PageResult = result.pages[index] ?? result.pages[0]
  if (!page) return <p className="muted">Los PDF no tienen páginas.</p>

  return (
    <section aria-label="Diferencias visuales">
      <div className="compare-pager">
        <button type="button" onClick={() => setIndex(index - 1)} disabled={index === 0}>
          <Icon name="chevronLeft" /> Anterior
        </button>
        <label>
          Página{' '}
          <select value={index} onChange={(e) => setIndex(Number(e.target.value))}>
            {result.pages.map((p, i) => (
              <option key={p.page} value={i}>
                {p.page} — {p.percent.toFixed(2)} % cambiado
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => setIndex(index + 1)} disabled={index >= result.pages.length - 1}>
          Siguiente <Icon name="chevronRight" />
        </button>
        <div className="view-tabs" role="group" aria-label="Imágenes visibles">
          {PANELS.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={panel === id} onClick={() => setPanel(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {page.sizeDiffers && (
        <p className="compare-warn" role="note">
          <Icon name="warning" /> Las páginas tienen distinto tamaño: se comparan sobre un lienzo común ({page.sizeLabel}) y el sobrante se rellena de blanco.
        </p>
      )}
      {(!page.existsA || !page.existsB) && (
        <p className="compare-warn" role="note">
          <Icon name="warning" /> Esta página solo existe en el PDF {page.existsA ? 'A' : 'B'}; el otro lado se muestra en blanco.
        </p>
      )}
      {/* key = página: las imágenes se recrean (y las URL anteriores se revocan) al cambiar. */}
      <div className={panel === 'all' ? 'compare-images' : 'compare-images single'} key={page.page}>
        {(panel === 'all' || panel === 'a') && (
          <PageImage blob={page.imageA} title="A (original)" alt={`Página ${page.page} del PDF A`} />
        )}
        {(panel === 'all' || panel === 'b') && (
          <PageImage blob={page.imageB} title="B (nuevo)" alt={`Página ${page.page} del PDF B`} />
        )}
        {(panel === 'all' || panel === 'diff') && (
          <PageImage
            blob={page.imageDiff}
            title={`Diferencias · ${page.percent.toFixed(2)} %`}
            alt={`Página ${page.page}: diferencias entre A y B marcadas en rojo`}
          />
        )}
      </div>
    </section>
  )
}
