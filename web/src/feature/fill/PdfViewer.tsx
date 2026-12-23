// Muestra un PDF que llega en Base64 y permite descargarlo.
//
// Base64 -> Blob -> URL "blob:http://localhost:5173/uuid" (createObjectURL).
// ❌ <iframe src="data:application/pdf;base64,...">: Chrome bloquea PDFs en data: URLs y
//    un string de 100 KB+ en el DOM es pesado.
// ✅ Blob URL: apunta a los bytes en memoria del navegador... que NO se liberan solos.
//
// Crear la URL y revocarla lo hace useObjectUrl (lo comparten el PDF y los .md/.txt/.json).
import type { ReactNode } from 'react'
import { pdfBlob } from './pdfBlob'
import { useObjectUrl } from './useObjectUrl'
import { Icon } from '../../lib/Icon'

// `actions`: lo que va junto a «Descargar» (p. ej. «Guardar»). El visor no sabe qué es.
type PdfViewerProps = { base64: string; filename: string; actions?: ReactNode }

// `pdfBlob` viene de un módulo: identidad ESTABLE (es dependencia del efecto de useObjectUrl).
export function PdfViewer({ base64, filename, actions }: PdfViewerProps) {
  const url = useObjectUrl(base64, pdfBlob)

  if (!url) return null

  return (
    <div className="pdf-viewer">
      {/* Fila de herramientas sobre el visor: descargar (+ guardar) en una sola línea. */}
      <div className="pdf-toolbar">
        <a href={url} download={filename} className="download" title={filename}>
          <Icon name="download" /> Descargar <span className="pdf-filename">{filename}</span>
        </a>
        {actions}
      </div>
      <iframe src={url} title={`PDF ${filename}`} />
    </div>
  )
}
