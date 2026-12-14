// Un formato del contenido extraído del PDF: texto plano + «Copiar» y «Descargar».
//
// 🔒 El contenido sale de lo que escribió el usuario: se pinta como TEXTO.
//   ❌ dangerouslySetInnerHTML (o convertir el Markdown a HTML): un `<img onerror=…>` se ejecutaría.
//   ✅ {content} dentro de <pre>: React lo escapa.
//
// «Copiar» (async, puede fallar) está en CopyButton: lo comparte la pestaña «Postman».
import { CopyButton } from './CopyButton'
import type { ExtractFormat } from './extractFormats'
import { useObjectUrl } from './useObjectUrl'
import { Icon } from '../../lib/Icon'

type ExtractedContentProps = {
  format: ExtractFormat
  content: string | undefined // undefined = la extracción falló; '' = el PDF no tiene texto
  pdfName: string
}

export function ExtractedContent({ format, content, pdfName }: ExtractedContentProps) {
  if (content === undefined) {
    return <p className="muted">No hay contenido en {format.label} para este PDF.</p>
  }
  if (content === '') return <p className="muted">El PDF no tiene texto que extraer.</p>

  const filename = `${pdfName.replace(/\.pdf$/i, '')}.${format.extension}`
  return <ContentView format={format} content={content} filename={filename} />
}

// Componente aparte: los hooks no pueden ir después de los `return` de arriba.
function ContentView({ format, content, filename }: { format: ExtractFormat; content: string; filename: string }) {
  const url = useObjectUrl(content, format.toBlob)

  return (
    <div className="extracted">
      <div className="extracted-actions">
        <CopyButton text={content} label="Copiar">
          {url && (
            <a href={url} download={filename} className="download">
              <Icon name="download" /> Descargar {filename}
            </a>
          )}
        </CopyButton>
      </div>
      {/* tabIndex: permite hacer scroll con el teclado. */}
      <pre className={format.id === 'markdown' ? 'wrap' : undefined} tabIndex={0}>
        {content}
      </pre>
    </div>
  )
}
