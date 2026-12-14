// Muestra un PDF que llega en Base64 y permite descargarlo.
//
// Base64 -> Blob -> URL "blob:http://localhost:5173/uuid" (createObjectURL).
// ❌ <iframe src="data:application/pdf;base64,...">: Chrome bloquea PDFs en data: URLs y
//    un string de 100 KB+ en el DOM es pesado.
// ✅ Blob URL: apunta a los bytes en memoria del navegador... que NO se liberan solos.
//
// Crear la URL y revocarla lo hace useObjectUrl (lo comparten el PDF y los .md/.txt/.json).
import { useObjectUrl } from './useObjectUrl'
import { Icon } from '../../lib/Icon'

// Fuera del componente: identidad ESTABLE (es dependencia del efecto de useObjectUrl).
function pdfBlob(base64: string): Blob {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
  return new Blob([bytes], { type: 'application/pdf' })
}

type PdfViewerProps = { base64: string; filename: string }

export function PdfViewer({ base64, filename }: PdfViewerProps) {
  const url = useObjectUrl(base64, pdfBlob)

  if (!url) return null

  return (
    <div className="pdf-viewer">
      <a href={url} download={filename} className="download">
        <Icon name="download" /> Descargar {filename}
      </a>
      <iframe src={url} title={`PDF ${filename}`} />
    </div>
  )
}
