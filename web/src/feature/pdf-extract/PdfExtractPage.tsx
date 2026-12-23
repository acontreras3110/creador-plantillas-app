// Utilidades › «PDF a texto»: elige un PDF y la API devuelve su contenido en Markdown, Texto y JSON
// (la misma extracción que «Rellenar»). Aquí se reutilizan las pestañas, «Copiar» y «Descargar».
//
// 🔑 Es una ACCIÓN que dispara el usuario al elegir el archivo -> useMutation (no useQuery: nada
//   que cachear ni reintentar). La cancelación es manual: un AbortController POR petición en un ref.
//   ❌ useEffect(() => extraer(file), [file])  -> el efecto lanzaría la petición sin evento y
//      StrictMode la duplicaría.
//   ✅ Se lanza desde el manejador del evento; la última petición manda (`mutation.variables`).
//
// 🔒 El contenido sale de un PDF ajeno: se pinta como TEXTO (ExtractedContent -> <pre>), nunca HTML.
import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { FilePicker } from '../compare/FilePicker'
import { ExtractedContent } from '../fill/ExtractedContent'
import { EXTRACT_FORMATS } from '../fill/extractFormats'
import { extractPdfContent } from './api'
import { Icon } from '../../lib/Icon'
import './pdfExtract.css'

// Mismo tope que la API: AWS Lambda admite 6 MB de petición y el Base64 pesa 4/3 (4 MB de PDF ~ 5,3 MB).
const MAX_BYTES = 4 * 1024 * 1024

/** data:...;base64,XXXX -> XXXX. FileReader convierte sin bloquear la interfaz. */
function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,/, ''))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

type Variables = { file: File; signal: AbortSignal }

export function PdfExtractPage() {
  const [file, setFile] = useState<File | null>(null)
  const [localError, setLocalError] = useState('') // validación y lectura: antes de llamar a la API
  const [view, setView] = useState<(typeof EXTRACT_FORMATS)[number]['id']>('markdown')
  const controller = useRef<AbortController | null>(null)
  const version = useRef(0) // descarta la lectura del archivo si el usuario eligió otro a mitad

  const extract = useMutation({
    mutationFn: async ({ file: picked, signal }: Variables) => extractPdfContent(await readBase64(picked), signal),
  })

  // Si se desmonta (p. ej. cierre de sesión) la petición ya no le sirve a nadie.
  useEffect(() => () => controller.current?.abort(), [])

  const choose = async (next: File | null) => {
    if (!next) return // se cerró el selector sin elegir: se queda lo que había
    const mine = ++version.current
    controller.current?.abort()
    extract.reset()
    setFile(next)
    setLocalError('')
    if (next.size > MAX_BYTES) return setLocalError('El PDF es demasiado grande (máximo 4 MB).')
    try {
      // Misma comprobación que la API: la cabecera %PDF- en el primer KB (el nombre no basta).
      const isPdf = (await next.slice(0, 1024).text()).includes('%PDF-')
      if (mine !== version.current) return
      if (!isPdf) return setLocalError('El archivo no es un PDF.')
    } catch {
      if (mine === version.current) setLocalError('No se pudo leer el archivo.')
      return
    }
    const mineController = new AbortController()
    controller.current = mineController
    extract.mutate({ file: next, signal: mineController.signal })
  }

  const cancel = () => controller.current?.abort()
  // Cancelar hace RECHAZAR la promesa: para useMutation es un «error». Derivado, sin otro useState.
  const cancelled = extract.isError && extract.variables.signal.aborted
  const error = localError || (extract.isError && !cancelled ? extract.error.message : '')
  const data = extract.data

  return (
    <section className="pdf-extract" aria-label="PDF a texto">
      <p className="muted">
        Elige un PDF para obtener su contenido en Markdown, Texto y JSON. El PDF se envía a la API para extraerlo; no se
        guarda.
      </p>
      <FilePicker label="PDF" file={file} disabled={extract.isPending} onChange={(next) => void choose(next)} />

      {extract.isPending && (
        <p className="pdf-extract-status" role="status">
          <Icon name="clock" /> Extrayendo contenido…
          <button type="button" onClick={cancel}>
            Cancelar
          </button>
        </p>
      )}
      {cancelled && (
        <p className="muted" role="status">
          Extracción cancelada.
        </p>
      )}
      {error && (
        <p className="error pdf-extract-notice" role="alert">
          <Icon name="warning" /> {error}
        </p>
      )}

      {data && (
        <div className="pdf-extract-result">
          {/* Fallo de extracción (o recorte): se ve en cualquier pestaña. */}
          {data.extractionError && (
            <p className="result-notice" role="alert">
              <Icon name="warning" /> {data.extractionError}.
            </p>
          )}
          <div className="view-tabs" role="group" aria-label="Formato">
            {EXTRACT_FORMATS.map(({ id, label }) => (
              <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>
                {label}
              </button>
            ))}
          </div>
          {EXTRACT_FORMATS.map((format) => (
            <div key={format.id} hidden={view !== format.id}>
              <ExtractedContent
                format={format}
                content={data.extracted?.[format.id]}
                pdfName={file?.name ?? 'documento.pdf'}
              />
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
