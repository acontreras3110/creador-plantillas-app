// VISOR del documento: un <iframe> con el HTML tal cual.
//
// ¿Por qué un iframe y no meter el HTML en un <div>?
//   ❌ <div dangerouslySetInnerHTML>: el CSS de la plantilla (`* { margin: 0 }`, `body {...}`,
//      `table {...}`) se mezclaría con el de la app y lo rompería todo (y al revés).
//   ✅ <iframe srcDoc>: es un DOCUMENTO aparte, con su propio CSS, igual que una pestaña
//      nueva. Se ve exactamente como el HTML original (y como lo imprimirá Playwright).
//
// Seguridad: sandbox="allow-same-origin" SIN "allow-scripts" -> los <script> de la
// plantilla NO se ejecutan. allow-same-origin solo sirve para que nosotros (el padre)
// podamos leer la altura del contenido y ajustar el iframe.
import { useMemo, useState } from 'react'
import { inertLinks } from './link'
import { contentHeight, PAGE_SIZES, readPageSize } from './pageSize'
import { useSheetZoom } from './useSheetZoom'
import { ZoomSelect } from './ZoomSelect'

const ZOOM_OPTIONS = [0.5, 0.6, 0.75, 1, 1.25]

type DocumentPreviewProps = {
  html: string
}

export function DocumentPreview({ html }: DocumentPreviewProps) {
  // Altura del documento: solo se conoce cuando el iframe termina de cargar.
  const [height, setHeight] = useState(0)
  const paper = PAGE_SIZES[readPageSize(html)]
  const srcDoc = useMemo(() => inertLinks(html), [html])
  const { zoom, setZoom, scale, deskRef } = useSheetZoom('preview', 0.6, paper.width)

  function handleLoad(e: React.SyntheticEvent<HTMLIFrameElement>) {
    setHeight(contentHeight(e.currentTarget))
  }

  return (
    <div className="preview">
      <div className="preview-toolbar">
        <span>Vista previa (tamaño {paper.label})</span>
        <ZoomSelect value={zoom} options={ZOOM_OPTIONS} onChange={setZoom} />
      </div>

      {/* "Mesa" gris con scroll; dentro, la hoja escalada con CSS zoom. */}
      <div className="preview-desk" ref={deskRef}>
        <div className="preview-sheet" style={{ zoom: scale, width: paper.width }}>
          <iframe
            title="Vista previa del documento"
            sandbox="allow-same-origin"
            srcDoc={srcDoc}
            onLoad={handleLoad}
            style={{ height, minHeight: paper.height }}
          />
        </div>
      </div>
    </div>
  )
}
